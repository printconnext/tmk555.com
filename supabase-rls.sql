-- =============================================================================
-- tmk555.com — Supabase Row Level Security (RLS) & Storage Security Policies
-- วิธีใช้งาน:
--   1. สร้างบัญชี Admin ใน Supabase Dashboard -> Authentication -> Users -> Add user
--      (แนะนำให้ปิด "Allow new users to sign up" ใน Authentication -> Providers -> Email)
--   2. เปิด Supabase Dashboard -> SQL Editor แล้วรันสคริปต์นี้ทั้งหมด
--   3. รันคำสั่งในหัวข้อ [6] ด้านล่างเพื่อกำหนดสิทธิ์ Admin ให้กับอีเมลที่สร้างไว้
--   4. ตรวจสอบด้วย Query ในหัวข้อ [7] ว่าไม่มี Policy เก่าที่เปิดสิทธิ์กว้างเกินไปหลงเหลืออยู่
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- [1] ตารางรายชื่อผู้ดูแลระบบ (Admin Allowlist) + ฟังก์ชันตรวจสอบสิทธิ์ is_admin()
--     ป้องกันกรณีมีผู้สมัครสมาชิกเองผ่าน Supabase Auth ไม่ให้ได้สิทธิ์แก้ไขข้อมูล
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_users_select_own" ON public.admin_users;
CREATE POLICY "admin_users_select_own"
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- ไม่อนุญาตให้ client ใดๆ INSERT/UPDATE/DELETE ตาราง admin_users (จัดการผ่าน SQL Editor เท่านั้น)
REVOKE INSERT, UPDATE, DELETE ON public.admin_users FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- -----------------------------------------------------------------------------
-- [2] ลบ Policy เก่าบนตารางของแอป (ป้องกันสิทธิ์เก่าที่เปิดกว้างเกินไปค้างอยู่)
--     และตั้งค่า RLS ใหม่สำหรับตาราง public.listings
--     - ผู้เยี่ยมชมทั่วไป (anon / authenticated): อ่านข้อมูลได้เท่านั้น
--     - Admin ที่ผ่าน Supabase Auth และอยู่ใน admin_users: เพิ่ม / แก้ไข / ลบ ได้
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('listings', 'settings', 'contact_messages')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END $$;

ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "listings_public_read" ON public.listings;
CREATE POLICY "listings_public_read"
  ON public.listings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "listings_admin_insert" ON public.listings;
CREATE POLICY "listings_admin_insert"
  ON public.listings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "listings_admin_update" ON public.listings;
CREATE POLICY "listings_admin_update"
  ON public.listings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "listings_admin_delete" ON public.listings;
CREATE POLICY "listings_admin_delete"
  ON public.listings
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- [3] ตารางตั้งค่าหน้าเว็บ (public.settings)
--     - ผู้เยี่ยมชมทั่วไป: อ่านเฉพาะค่าหน้าเว็บสาธารณะ (ซ่อน inbox และ contact_email)
--     - Admin: อ่าน / เพิ่ม / แก้ไข / ลบ ได้ทั้งหมด
-- -----------------------------------------------------------------------------
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "settings_public_read" ON public.settings;
CREATE POLICY "settings_public_read"
  ON public.settings
  FOR SELECT
  TO anon
  USING (key NOT IN ('inbox', 'contact_email'));

DROP POLICY IF EXISTS "settings_authenticated_read" ON public.settings;
CREATE POLICY "settings_authenticated_read"
  ON public.settings
  FOR SELECT
  TO authenticated
  USING (key NOT IN ('inbox', 'contact_email') OR public.is_admin());

DROP POLICY IF EXISTS "settings_admin_insert" ON public.settings;
CREATE POLICY "settings_admin_insert"
  ON public.settings
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "settings_admin_update" ON public.settings;
CREATE POLICY "settings_admin_update"
  ON public.settings
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "settings_admin_delete" ON public.settings;
CREATE POLICY "settings_admin_delete"
  ON public.settings
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- [4] ตารางข้อความติดต่อจากลูกค้า (public.contact_messages)
--     แยกออกจาก settings เพื่อไม่ให้ผู้เยี่ยมชมแก้ไขตาราง settings และป้องกันข้อมูลลูกค้ารั่วไหล
--     - ผู้เยี่ยมชมทั่วไป: ส่งข้อความใหม่ (INSERT) ได้อย่างเดียว อ่านของคนอื่นไม่ได้
--     - Admin: อ่าน / แก้ไข / ลบ ข้อความได้ทั้งหมด
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 200),
  email text NOT NULL CHECK (char_length(trim(email)) BETWEEN 3 AND 254),
  phone text NOT NULL CHECK (char_length(trim(phone)) BETWEEN 1 AND 50),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 5000),
  subject text CHECK (subject IS NULL OR char_length(subject) <= 300),
  link text CHECK (link IS NULL OR char_length(link) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contact_messages_public_insert" ON public.contact_messages;
CREATE POLICY "contact_messages_public_insert"
  ON public.contact_messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(trim(name)) BETWEEN 1 AND 200
    AND char_length(trim(email)) BETWEEN 3 AND 254
    AND char_length(trim(phone)) BETWEEN 1 AND 50
    AND char_length(trim(message)) BETWEEN 1 AND 5000
  );

DROP POLICY IF EXISTS "contact_messages_admin_select" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_select"
  ON public.contact_messages
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "contact_messages_admin_update" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_update"
  ON public.contact_messages
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "contact_messages_admin_delete" ON public.contact_messages;
CREATE POLICY "contact_messages_admin_delete"
  ON public.contact_messages
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- -----------------------------------------------------------------------------
-- [5] Supabase Storage Bucket: property-images
--     - กำหนด file_size_limit = 5 MB (5242880 bytes)
--     - กำหนด allowed_mime_types เฉพาะ image/jpeg, image/png, image/webp
--     - ผู้เยี่ยมชมทั่วไป: ดูรูปได้ (public bucket)
--     - Admin: อัปโหลด / แก้ไข / ลบ รูปได้เท่านั้น
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'property-images',
  'property-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ลบ Policy เก่าเฉพาะที่เกี่ยวกับ bucket 'property-images' (ไม่กระทบ bucket อื่น)
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        coalesce(qual, '') ILIKE '%property-images%'
        OR coalesce(with_check, '') ILIKE '%property-images%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', pol.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "property_images_public_read" ON storage.objects;
CREATE POLICY "property_images_public_read"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'property-images');

DROP POLICY IF EXISTS "property_images_admin_insert" ON storage.objects;
CREATE POLICY "property_images_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'property-images'
    AND public.is_admin()
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp')
  );

DROP POLICY IF EXISTS "property_images_admin_update" ON storage.objects;
CREATE POLICY "property_images_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'property-images'
    AND public.is_admin()
  )
  WITH CHECK (
    bucket_id = 'property-images'
    AND public.is_admin()
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp')
  );

DROP POLICY IF EXISTS "property_images_admin_delete" ON storage.objects;
CREATE POLICY "property_images_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'property-images'
    AND public.is_admin()
  );

COMMIT;

-- =============================================================================
-- [6] เพิ่มบัญชี Admin (แก้ไข 'admin@tmk555.com' เป็นอีเมลจริงที่สร้างใน Authentication > Users)
--     เอาเครื่องหมาย -- ออกแล้วรันเฉพาะคำสั่งด้านล่างนี้
-- =============================================================================
-- INSERT INTO public.admin_users (user_id, email)
-- SELECT id, email
-- FROM auth.users
-- WHERE email = 'admin@tmk555.com'
-- ON CONFLICT (user_id) DO NOTHING;

-- =============================================================================
-- [7] ตรวจสอบ Policy ทั้งหมดที่ใช้งานอยู่ (หากเจอ Policy เก่าที่เปิดสิทธิ์ให้ anon/public เขียนได้ ให้ลบออก)
-- =============================================================================
-- SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
-- FROM pg_policies
-- WHERE (schemaname = 'public' AND tablename IN ('admin_users', 'listings', 'settings', 'contact_messages'))
--    OR (schemaname = 'storage' AND tablename = 'objects')
-- ORDER BY schemaname, tablename, policyname;
