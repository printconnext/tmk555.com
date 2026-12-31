"use client";

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/utils/supabase';

const ALLOWED_IMAGE_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const ALLOWED_IMAGE_EXTENSIONS = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPT_IMAGE_TYPES = 'image/jpeg,image/png,image/webp';

function generateSafeUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('เบราว์เซอร์ไม่รองรับการสร้างชื่อไฟล์แบบปลอดภัย (Web Crypto API)');
}

function validateImageFile(file) {
  if (!file) {
    return { valid: false, error: 'ไม่พบไฟล์ที่เลือก' };
  }

  const mimeType = (file.type || '').toLowerCase();
  const safeExt = ALLOWED_IMAGE_MIME_TO_EXT[mimeType];
  if (!safeExt) {
    return {
      valid: false,
      error: `ไฟล์ "${file.name}" ไม่รองรับ (รองรับเฉพาะ JPG, PNG, WebP เท่านั้น)`,
    };
  }

  const nameParts = (file.name || '').split('.');
  const rawExt = nameParts.length > 1 ? nameParts.pop().toLowerCase() : '';
  if (!rawExt || ALLOWED_IMAGE_EXTENSIONS[rawExt] !== mimeType) {
    return {
      valid: false,
      error: `นามสกุลไฟล์ "${file.name}" ไม่ตรงกับชนิดภาพ (รองรับเฉพาะ .jpg, .jpeg, .png, .webp)`,
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: `ไฟล์ "${file.name}" มีขนาด 0 ไบต์` };
  }

  if (file.size > MAX_UPLOAD_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    return {
      valid: false,
      error: `ไฟล์ "${file.name}" มีขนาด ${sizeMb} MB เกินกำหนดสูงสุด 5 MB`,
    };
  }

  return { valid: true, ext: safeExt, mimeType };
}

async function uploadValidatedImage(file, folder = '') {
  const check = validateImageFile(file);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const prefix = folder ? `${folder.replace(/^\/+|\/+$/g, '')}/` : '';
  const filePath = `${prefix}${generateSafeUuid()}.${check.ext}`;

  const { error: uploadError } = await supabase.storage
    .from('property-images')
    .upload(filePath, file, {
      contentType: check.mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`อัปโหลดรูป "${file.name}" ล้มเหลว: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('property-images').getPublicUrl(filePath);
  return data.publicUrl;
}

export default function AdminPage() {
  const isConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(isConfigured);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [adminStatus, setAdminStatus] = useState('unknown'); // 'unknown' | 'verified' | 'not_admin' | 'rls_not_setup'
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('listings');
  
  // โหมดของฟอร์ม (สร้างใหม่ หรือ แก้ไข)
  const [listings, setListings] = useState([]);
  const [mode, setMode] = useState('create'); // 'create' | 'edit'
  
  const defaultForm = {
    title: '', prov: '', area: '', type: ['sea'], 
    rai: 0, ngan: 0, wa: 0, ppw: '', ppr: '', total: '', 
    road: '', util: '', front: '', feat: '', deed: 'โฉนด น.ส.4 จ.', map_url: ''
  };
  
  const [form, setForm] = useState(defaultForm);
  const [imageFile, setImageFile] = useState(null);
  const [galleryFiles, setGalleryFiles] = useState([]);

  // ตั้งค่าหน้าแรก (Hero)
  const [heroBanner, setHeroBanner] = useState('');
  const [bannerFile, setBannerFile] = useState(null);
  const [heroEyebrow, setHeroEyebrow] = useState('ที่ดินริมทะเล · พูลวิลล่า · บ้านพักตากอากาศ');
  const [heroTitle, setHeroTitle] = useState('ที่ดินริมทะเล<br /><em>ตรวจโฉนดแล้ว</em>ทุกแปลง');
  const [heroSubtitle, setHeroSubtitle] = useState('เราคัดเฉพาะแปลงที่มีโฉนด ทางเข้าออกชัดเจน และถ่ายภาพโดรนจากหน้างานจริง ทั้งอันดามัน อ่าวไทย และวิวภูเขา');
  
  const [whyEyebrow, setWhyEyebrow] = useState('มาตรฐานทิพย์มงคล555');
  const [whyTitle, setWhyTitle] = useState('ก่อนลงประกาศ เราตรวจให้ครบ 3 เรื่อง');
  const [whyImg, setWhyImg] = useState('https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&q=80&w=800');
  const [whyFile, setWhyFile] = useState(null);
  const [why1Title, setWhy1Title] = useState('เอกสารสิทธิ์');
  const [why1Desc, setWhy1Desc] = useState('ตรวจสารบัญโฉนดที่สำนักงานที่ดิน ดูภาระจำนองและชื่อเจ้าของให้ตรงกับผู้ขาย');
  const [why2Title, setWhy2Title] = useState('ทางเข้าออกและสาธารณูปโภค');
  const [why2Desc, setWhy2Desc] = useState('ยืนยันว่ามีทางสาธารณะหรือภาระจำยอม รวมถึงระยะไฟฟ้าและประปาถึงแปลง');
  const [why3Title, setWhy3Title] = useState('หน้างานจริง');
  const [why3Desc, setWhy3Desc] = useState('ถ่ายโดรนมุมสูงและวัดหน้ากว้างติดถนนหรือติดหาด ให้ภาพตรงกับที่ไปเห็นจริง');
  
  const [contactEmail, setContactEmail] = useState('');
  const [inbox, setInbox] = useState([]);
  
  const [savingBanner, setSavingBanner] = useState(false);

  const fetchSettings = useCallback(async () => {
    const { data } = await supabase.from('settings').select('*');
    let legacyInbox = [];
    if (data) {
      const s = Object.fromEntries(data.map(x => [x.key, x.value]));
      if (s.hero_banner) setHeroBanner(s.hero_banner);
      if (s.hero_eyebrow) setHeroEyebrow(s.hero_eyebrow);
      if (s.hero_title) setHeroTitle(s.hero_title);
      if (s.hero_subtitle) setHeroSubtitle(s.hero_subtitle);
      
      if (s.why_eyebrow) setWhyEyebrow(s.why_eyebrow);
      if (s.why_title) setWhyTitle(s.why_title);
      if (s.why_img) setWhyImg(s.why_img);
      if (s.why_1_title) setWhy1Title(s.why_1_title);
      if (s.why_1_desc) setWhy1Desc(s.why_1_desc);
      if (s.why_2_title) setWhy2Title(s.why_2_title);
      if (s.why_2_desc) setWhy2Desc(s.why_2_desc);
      if (s.why_3_title) setWhy3Title(s.why_3_title);
      if (s.why_3_desc) setWhy3Desc(s.why_3_desc);
      if (s.contact_email) setContactEmail(s.contact_email);
      if (s.inbox) {
        try {
          const parsed = JSON.parse(s.inbox);
          if (Array.isArray(parsed)) {
            legacyInbox = parsed.map((msg) => ({ ...msg, _source: 'legacy' }));
          }
        } catch (_e) {}
      }
    }

    // ดึงข้อความจากตาราง contact_messages (ปลอดภัยด้วย RLS) และรวมกับข้อความเก่าถ้ามี
    const { data: msgRows, error: msgErr } = await supabase
      .from('contact_messages')
      .select('*')
      .order('created_at', { ascending: false });

    if (!msgErr && Array.isArray(msgRows)) {
      const formatted = msgRows.map((row) => ({
        id: `cm-${row.id}`,
        dbId: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone,
        message: row.message,
        subject: row.subject,
        link: row.link,
        date: row.created_at ? new Date(row.created_at).toLocaleString('th-TH') : '',
        _source: 'contact_messages',
      }));
      setInbox([...formatted, ...legacyInbox]);
    } else {
      setInbox(legacyInbox);
    }
  }, []);

  const fetchListings = useCallback(async () => {
    const { data, error } = await supabase.from('listings').select('*').order('id', { ascending: false });
    if (!error && data) {
      setListings(data);
    }
  }, []);

  useEffect(() => {
    if (!isConfigured) {
      return;
    }

    let isMounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!isMounted) return;
      if (error) {
        setAuthError(error.message);
      }
      setSession(data?.session ?? null);
      setAuthLoading(false);
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted) return;
      setSession(nextSession ?? null);
      setAuthLoading(false);
      if (!nextSession) {
        setListings([]);
        setInbox([]);
        setAdminStatus('unknown');
      }
    });

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [isConfigured]);

  useEffect(() => {
    if (!isConfigured || !session) return;

    let isMounted = true;

    async function loadAdminData() {
      const { data: isAdminResult, error: rpcError } = await supabase.rpc('is_admin');
      if (!isMounted) return;

      if (rpcError) {
        // กรณียังไม่ได้รัน supabase-rls.sql (ยังไม่มีฟังก์ชัน is_admin)
        setAdminStatus('rls_not_setup');
      } else if (isAdminResult === true) {
        setAdminStatus('verified');
      } else {
        setAdminStatus('not_admin');
      }

      await Promise.all([fetchListings(), fetchSettings()]);
    }

    loadAdminData();
    return () => {
      isMounted = false;
    };
  }, [isConfigured, session, fetchListings, fetchSettings]);

  async function handleSettingsSave(e) {
    e.preventDefault();
    setSavingBanner(true);
    try {
      let imgUrl = heroBanner;
      if (bannerFile) {
        imgUrl = await uploadValidatedImage(bannerFile, 'banner');
      }
      
      let wImgUrl = whyImg;
      if (whyFile) {
        wImgUrl = await uploadValidatedImage(whyFile, 'banner');
      }
      
      // บันทึกลงตาราง settings
      const updates = [
        { key: 'hero_banner', value: imgUrl },
        { key: 'hero_eyebrow', value: heroEyebrow },
        { key: 'hero_title', value: heroTitle },
        { key: 'hero_subtitle', value: heroSubtitle },
        { key: 'why_img', value: wImgUrl },
        { key: 'why_eyebrow', value: whyEyebrow },
        { key: 'why_title', value: whyTitle },
        { key: 'why_1_title', value: why1Title },
        { key: 'why_1_desc', value: why1Desc },
        { key: 'why_2_title', value: why2Title },
        { key: 'why_2_desc', value: why2Desc },
        { key: 'why_3_title', value: why3Title },
        { key: 'why_3_desc', value: why3Desc },
        { key: 'contact_email', value: contactEmail }
      ];

      for (const item of updates) {
        if (!item.value && (item.key === 'hero_banner' || item.key === 'why_img')) continue; // ข้ามถ้าไม่มีรูป
        
        const { error } = await supabase.from('settings').upsert({ key: item.key, value: item.value }, { onConflict: 'key' });
        if (error) {
          throw new Error(`บันทึกการตั้งค่า "${item.key}" ไม่สำเร็จ: ${error.message}`);
        }
      }
      
      setHeroBanner(imgUrl);
      setBannerFile(null);
      setWhyImg(wImgUrl);
      setWhyFile(null);
      alert('บันทึกการตั้งค่าหน้าเว็บสำเร็จ!');
    } catch(err) {
      alert('เกิดข้อผิดพลาดในการบันทึกการตั้งค่า: ' + err.message);
    }
    setSavingBanner(false);
  }

  const handleEdit = (item) => {
    setMode('edit');
    const itemPpw = item.ppw != null && item.ppw !== '' ? item.ppw : '';
    const itemPpr = itemPpw !== '' ? Math.round(Number(itemPpw) * 400) : '';
    const itemTotalWa = (Number(item.rai) || 0) * 400 + (Number(item.ngan) || 0) * 100 + (Number(item.wa) || 0);
    const itemTotal = item.total != null && item.total !== '' ? item.total : (itemPpw !== '' && itemTotalWa > 0 ? Math.round(itemTotalWa * Number(itemPpw)) : '');

    setForm({
      id: item.id,
      title: item.title || '', prov: item.prov || '', area: item.area || '', 
      type: typeof item.type === 'string' ? item.type.split(',').filter(Boolean) : (item.type || ['sea']),
      rai: item.rai || 0, ngan: item.ngan || 0, wa: item.wa || 0, 
      ppw: itemPpw,
      ppr: itemPpr,
      total: itemTotal,
      road: item.road || '', util: item.util || '', front: item.front || '', 
      feat: item.feat ? item.feat.join(', ') : '', 
      deed: item.deed || 'โฉนด น.ส.4 จ.',
      img: item.img || '',
      gallery: item.gallery || [],
      map_url: item.map_url || ''
    });
    // เคลียร์ไฟล์ที่รออัปโหลด
    setImageFile(null);
    setGalleryFiles([]);
    window.scrollTo(0, 0); // เลื่อนจอขึ้นบนสุด
  };

  const handleCreateNew = () => {
    setMode('create');
    setForm(defaultForm);
    setImageFile(null);
    setGalleryFiles([]);
  };

  async function handleDelete(id) {
    if (confirm('คุณแน่ใจหรือไม่ว่าต้องการลบแปลงนี้? (ไม่สามารถกู้คืนได้)')) {
      const { error } = await supabase.from('listings').delete().eq('id', id);
      if (error) {
        alert('ลบข้อมูลไม่สำเร็จ: ' + error.message);
        return;
      }
      alert('ลบเรียบร้อยแล้ว');
      fetchListings();
      if (form.id === id) handleCreateNew();
    }
  }

  async function handleDeleteMessage(msg) {
    if (msg._source !== 'contact_messages' || !msg.dbId) return;
    if (!confirm('ต้องการลบข้อความนี้ใช่หรือไม่?')) return;
    const { error } = await supabase.from('contact_messages').delete().eq('id', msg.dbId);
    if (error) {
      alert('ลบข้อความไม่สำเร็จ: ' + error.message);
      return;
    }
    setInbox((prev) => prev.filter((item) => item.id !== msg.id));
  }

  const handleSingleFileSelect = (file, setter, inputEl) => {
    if (!file) {
      setter(null);
      return;
    }
    const check = validateImageFile(file);
    if (!check.valid) {
      alert(check.error);
      if (inputEl) inputEl.value = '';
      setter(null);
      return;
    }
    setter(file);
  };

  const handleGalleryFileSelect = (filesList, inputEl) => {
    const selected = Array.from(filesList || []);
    const validFiles = [];
    const errors = [];

    for (const file of selected) {
      const check = validateImageFile(file);
      if (check.valid) {
        validFiles.push(file);
      } else {
        errors.push(check.error);
      }
    }

    if (errors.length > 0) {
      alert(errors.join('\n'));
    }
    if (inputEl) inputEl.value = '';
    if (validFiles.length > 0) {
      setGalleryFiles((prev) => [...prev, ...validFiles]);
    }
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (!isConfigured) return alert("กรุณาตั้งค่าฐานข้อมูล Supabase ก่อนครับ (ติดต่อทีมพัฒนา)");
    
    setLoading(true);
    let imgUrl = form.img || ""; // ถ้าแก้ไข จะใช้รูปเดิมเป็นค่าเริ่มต้น
    let galleryUrls = form.gallery || [];
    
    try {
      // อัปโหลดรูปภาพหลัก (ถ้ามีการเลือกรูปใหม่) พร้อมตรวจชนิดและขนาดไฟล์
      if (imageFile) {
        imgUrl = await uploadValidatedImage(imageFile);
      }

      // อัปโหลดรูปภาพประกอบ (Gallery) ถ้ามีการเลือกรูปใหม่
      if (galleryFiles && galleryFiles.length > 0) {
        const newGalleryUrls = [];
        const maxFiles = Math.min(galleryFiles.length, 10);
        for (let i = 0; i < maxFiles; i++) {
          const publicUrl = await uploadValidatedImage(galleryFiles[i], 'gallery');
          newGalleryUrls.push(publicUrl);
        }
        // นำรูปเก่าที่เหลืออยู่ มารวมกับรูปใหม่ที่เพิ่งอัปโหลด
        galleryUrls = [...(form.gallery || []), ...newGalleryUrls];
      } else {
        // ถ้าไม่มีการเลือกไฟล์ใหม่เลย ก็ใช้รูปเก่าที่เหลืออยู่
        galleryUrls = form.gallery || [];
      }

      // เตรียมข้อมูลบันทึก (ตัด ppr ออก เพื่อไม่ให้เกิด schema error หากตาราง Supabase ยังไม่มีคอลัมน์ ppr)
      const { id: _formId, ppr: _ppr, ...formDataToSave } = form;

      const payload = { 
        ...formDataToSave,
        // type แปลง array เป็น string เวลาเซฟลงฐานข้อมูล
        type: Array.isArray(form.type) ? form.type.join(',') : form.type,
        rai: form.rai === '' ? 0 : Number(form.rai),
        ngan: form.ngan === '' ? 0 : Number(form.ngan),
        wa: form.wa === '' ? 0 : Number(form.wa),
        ppw: form.ppw === '' ? null : Number(form.ppw),
        total: form.total === '' ? null : Number(form.total),
        img: imgUrl,
        gallery: galleryUrls,
        feat: form.feat ? form.feat.split(',').map(f => f.trim()).filter(Boolean) : [],
        map_url: form.map_url || null
      };

      if (mode === 'edit') {
        const { error } = await supabase.from('listings').update(payload).eq('id', form.id);
        if (error) throw error;
        alert('อัปเดตข้อมูลเรียบร้อยแล้ว!');
      } else {
        const { error } = await supabase.from('listings').insert([payload]);
        if (error) throw error;
        alert('เพิ่มแปลงที่ดินใหม่เรียบร้อยแล้ว!');
      }
      
      setLoading(false);
      handleCreateNew(); // กลับสู่โหมดเพิ่มข้อมูล
      fetchListings(); // รีเฟรชรายการ
      
    } catch (err) {
      alert('เกิดข้อผิดพลาด: ' + err.message);
      setLoading(false);
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    
    setForm(prev => {
      const next = { ...prev, [name]: value };
      
      const curRai = name === 'rai' ? (value === '' ? 0 : Number(value)) : (prev.rai === '' ? 0 : Number(prev.rai));
      const curNgan = name === 'ngan' ? (value === '' ? 0 : Number(value)) : (prev.ngan === '' ? 0 : Number(prev.ngan));
      const curWa = name === 'wa' ? (value === '' ? 0 : Number(value)) : (prev.wa === '' ? 0 : Number(prev.wa));
      const totalWa = (curRai * 400) + (curNgan * 100) + curWa;
      
      if (name === 'ppw') {
        // เมื่อกรอกราคาต่อตารางวา -> คำนวณราคาต่อไร่ และ ราคารวม อัตโนมัติ
        if (value === '') {
          next.ppr = '';
          next.total = '';
        } else {
          const numPpw = Number(value);
          next.ppr = Math.round(numPpw * 400);
          next.total = totalWa > 0 ? Math.round(totalWa * numPpw) : '';
        }
      } else if (name === 'ppr') {
        // เมื่อกรอกราคาต่อไร่ -> คำนวณราคาต่อตารางวา และ ราคารวม อัตโนมัติ
        if (value === '') {
          next.ppw = '';
          next.total = '';
        } else {
          const numPpr = Number(value);
          const calcPpw = Math.round(numPpr / 400);
          next.ppw = calcPpw;
          next.total = totalWa > 0 ? Math.round(totalWa * (numPpr / 400)) : '';
        }
      } else if (name === 'rai' || name === 'ngan' || name === 'wa') {
        // เมื่อเปลี่ยนขนาดพื้นที่ ไร่ / งาน / ตารางวา
        if (next.ppw !== '' && next.ppw != null) {
          const numPpw = Number(next.ppw);
          next.total = totalWa > 0 ? Math.round(totalWa * numPpw) : '';
        } else if (next.ppr !== '' && next.ppr != null) {
          const numPpr = Number(next.ppr);
          next.total = totalWa > 0 ? Math.round(totalWa * (numPpr / 400)) : '';
        }
      }
      
      return next;
    });
  };

  const handleTypeToggle = (typeVal) => {
    setForm(prev => {
      const currentTypes = Array.isArray(prev.type) ? prev.type : (prev.type ? prev.type.split(',') : []);
      if (currentTypes.includes(typeVal)) {
        return { ...prev, type: currentTypes.filter(t => t !== typeVal) };
      } else {
        return { ...prev, type: [...currentTypes, typeVal] };
      }
    });
  };

  const typeOptions = [
    { id: 'sea', label: 'ที่ดินติดทะเล' },
    { id: 'villa', label: 'พูลวิลล่า / บ้านพัก' },
    { id: 'hill', label: 'ที่ดินวิวภูเขา' },
    { id: 'agri', label: 'ที่ดินเพื่อการเกษตร' },
    { id: 'invest', label: 'ที่ดินเพื่อการลงทุนอสังหาฯ' },
    { id: 'industry', label: 'ที่ดินเพื่ออุตสาหกรรม' }
  ];

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');

    if (!isConfigured) {
      setAuthError('ยังไม่ได้ตั้งค่า NEXT_PUBLIC_SUPABASE_URL และ NEXT_PUBLIC_SUPABASE_ANON_KEY');
      return;
    }

    const email = emailInput.trim();
    if (!email || !passwordInput) {
      setAuthError('กรุณากรอกอีเมลและรหัสผ่าน');
      return;
    }

    setAuthSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password: passwordInput,
      });
      if (error) {
        setAuthError('อีเมลหรือรหัสผ่านไม่ถูกต้อง: ' + error.message);
      } else {
        setPasswordInput('');
      }
    } catch (err) {
      setAuthError('ไม่สามารถเชื่อมต่อระบบยืนยันตัวตนได้: ' + err.message);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setPasswordInput('');
  };

  if (authLoading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', background: '#f5f7fa', fontFamily: 'sans-serif', color: '#4b5563' }}>
        กำลังตรวจสอบสิทธิ์การเข้าใช้งาน...
      </div>
    );
  }

  if (!session) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', background: '#f5f7fa', fontFamily: 'sans-serif', padding: '16px' }}>
        <form onSubmit={handleLogin} style={{ background: 'white', padding: '40px', borderRadius: '8px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)', width: '100%', maxWidth: '380px', boxSizing: 'border-box' }}>
          <h2 style={{ margin: '0 0 8px 0', fontSize: '1.5rem', color: '#111827', textAlign: 'center' }}>🔒 เข้าสู่ระบบ Admin</h2>
          <p style={{ margin: '0 0 24px 0', fontSize: '0.88rem', color: '#6b7280', textAlign: 'center' }}>ยืนยันตัวตนด้วยบัญชี Supabase Auth</p>

          <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', color: '#374151', marginBottom: '6px' }}>อีเมลผู้ดูแลระบบ</label>
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="admin@tmk555.com"
            autoComplete="email"
            required
            autoFocus
            style={{ width: '100%', padding: '12px 16px', marginBottom: '16px', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '16px', boxSizing: 'border-box' }}
          />

          <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', color: '#374151', marginBottom: '6px' }}>รหัสผ่าน</label>
          <input
            type="password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="รหัสผ่าน..."
            autoComplete="current-password"
            required
            style={{ width: '100%', padding: '12px 16px', marginBottom: '16px', border: '1px solid #d1d5db', borderRadius: '6px', fontSize: '16px', boxSizing: 'border-box' }}
          />

          {authError && (
            <div style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '6px', padding: '10px 12px', fontSize: '13px', marginBottom: '16px' }}>
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={authSubmitting}
            style={{ width: '100%', padding: '12px', fontSize: '16px', background: '#10b981', color: 'white', border: 'none', borderRadius: '6px', cursor: authSubmitting ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: authSubmitting ? 0.7 : 1 }}
          >
            {authSubmitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="admin-wrapper" style={{ padding: '20px', fontFamily: 'sans-serif', background: '#f5f7fa', minHeight: '100vh' }}>
      <style>{`
        .admin-layout { display: flex; gap: 24px; max-width: 1200px; margin: 0 auto; flex-wrap: wrap; }
        .admin-form-col { flex: 2; min-width: 300px; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); }
        .admin-list-col { flex: 1; min-width: 300px; background: white; padding: 24px; border-radius: 8px; box-shadow: 0 4px 6px rgba(0,0,0,0.1); align-self: flex-start; position: sticky; top: 20px; max-height: calc(100vh - 40px); display: flex; flex-direction: column; }
        .admin-input { width: 100%; padding: 8px 12px; border: 1px solid #ccc; border-radius: 4px; box-sizing: border-box; margin-top: 4px; }
        .admin-btn { padding: 10px 16px; border: none; border-radius: 4px; cursor: pointer; color: white; font-weight: bold; }
        .admin-btn-primary { background: #10b981; }
        .admin-btn-edit { background: #3b82f6; }
        .admin-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
        .admin-list-item { display: flex; gap: 12px; border: 1px solid #eee; padding: 12px; border-radius: 6px; margin-bottom: 12px; background: #fafafa; }
        .admin-tab-btn { padding: 12px 24px; border: none; border-radius: 8px; cursor: pointer; font-size: 1.1rem; font-weight: bold; transition: all 0.2s; }
        .admin-tab-active { background: #10b981; color: white; box-shadow: 0 4px 6px rgba(16, 185, 129, 0.2); }
        .admin-tab-inactive { background: white; color: #4b5563; border: 1px solid #e5e7eb; }
        .admin-tab-inactive:hover { background: #f9fafb; }
      `}</style>
      
      <div style={{ maxWidth: '1200px', margin: '0 auto 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <button onClick={() => setActiveTab('listings')} className={`admin-tab-btn ${activeTab === 'listings' ? 'admin-tab-active' : 'admin-tab-inactive'}`}>
            📋 จัดการแปลงที่ดิน
          </button>
          <button onClick={() => setActiveTab('inbox')} className={`admin-tab-btn ${activeTab === 'inbox' ? 'admin-tab-active' : 'admin-tab-inactive'}`}>
            📩 กล่องข้อความ{inbox && inbox.length > 0 ? ` (${inbox.length})` : ''}
          </button>
          <button onClick={() => setActiveTab('settings')} className={`admin-tab-btn ${activeTab === 'settings' ? 'admin-tab-active' : 'admin-tab-inactive'}`}>
            ⚙️ ตั้งค่าหน้าเว็บ
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'white', padding: '8px 14px', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
          <span style={{ fontSize: '13px', color: '#4b5563' }}>👤 {session.user?.email}</span>
          <button
            type="button"
            onClick={handleSignOut}
            style={{ padding: '6px 12px', background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: '6px', cursor: 'pointer', fontSize: '13px', fontWeight: 'bold' }}
          >
            ออกจากระบบ
          </button>
        </div>
      </div>

      {adminStatus === 'not_admin' && (
        <div style={{ maxWidth: '1200px', margin: '0 auto 20px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '14px 16px', borderRadius: '8px', fontSize: '14px' }}>
          <b>⚠️ บัญชีนี้ยังไม่ได้รับสิทธิ์ Admin ในตาราง <code>public.admin_users</code></b> — คุณจะยังไม่สามารถบันทึก แก้ไข ลบข้อมูล หรืออัปโหลดรูปได้ กรุณาเพิ่มอีเมล <code>{session.user?.email}</code> ลงใน <code>public.admin_users</code> ผ่าน Supabase SQL Editor (ดูคำสั่งในไฟล์ <code>supabase-rls.sql</code>)
        </div>
      )}

      {adminStatus === 'rls_not_setup' && (
        <div style={{ maxWidth: '1200px', margin: '0 auto 20px', background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', padding: '14px 16px', borderRadius: '8px', fontSize: '14px' }}>
          <b>ℹ️ แจ้งเตือนความปลอดภัย:</b> ยังไม่พบฟังก์ชัน <code>public.is_admin()</code> บน Supabase กรุณารันไฟล์ <code>supabase-rls.sql</code> ใน Supabase SQL Editor เพื่อเปิดใช้งาน RLS Policies ให้ครบถ้วนก่อนนำขึ้น Production
        </div>
      )}

      {!isConfigured && (
        <div style={{ maxWidth: '1200px', margin: '0 auto 24px' }} className="bg-amber-50 border-l-4 border-amber-500 p-4">
          <p className="text-amber-700">รอการเชื่อมต่อฐานข้อมูล Supabase...</p>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="admin-layout" style={{ maxWidth: '900px' }}>
          <div className="admin-form-col">
            <form onSubmit={handleSettingsSave} style={{ marginBottom: '32px' }}>
          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '1.2rem', margin: '0 0 16px 0', borderBottom: '1px solid #eee', paddingBottom: '8px' }}>⚙️ ตั้งค่าหน้าแรก (Hero Section)</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              
              <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '250px' }}>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อความบรรทัดบน (Eyebrow)</label>
                  <input type="text" value={heroEyebrow} onChange={(e) => setHeroEyebrow(e.target.value)} className="admin-input" />
                </div>
              </div>

            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '250px' }}>
                <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>พาดหัวหลัก (Title)</label>
                <input type="text" value={heroTitle} onChange={(e) => setHeroTitle(e.target.value)} className="admin-input" />
                <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#666' }}>ใช้โค้ด HTML ได้ เช่น <code>&lt;br /&gt;</code> เพื่อขึ้นบรรทัดใหม่ หรือ <code>&lt;em&gt;ข้อความ&lt;/em&gt;</code> สำหรับตัวเอียงสีทอง</p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '250px' }}>
                <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อความอธิบาย (Subtitle)</label>
                <textarea value={heroSubtitle} onChange={(e) => setHeroSubtitle(e.target.value)} className="admin-input" rows="3"></textarea>
              </div>
            </div>

            <hr style={{ border: 'none', borderTop: '1px solid #eee', margin: '8px 0' }} />

            <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ width: '120px' }}>
                <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ภาพปก (Banner)</label>
                {heroBanner && <img src={heroBanner} style={{ width: '120px', height: '60px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #ccc' }} />}
              </div>
              <div style={{ flex: 1, minWidth: '200px' }}>
                <input type="file" accept={ACCEPT_IMAGE_TYPES} onChange={(e) => handleSingleFileSelect(e.target.files?.[0], setBannerFile, e.target)} className="admin-input" />
                <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#666' }}>รองรับ JPG, PNG, WebP ขนาดไม่เกิน 5 MB แนะนำแนวนอน 1920x1080px</p>
              </div>
            </div>
            
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '1.2rem', margin: '0 0 16px 0', borderBottom: '1px solid #eee', paddingBottom: '8px' }}>⚙️ ตั้งค่ามาตรฐาน (Why Choose Us)</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              
              <div className="admin-grid">
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อความบรรทัดบน (Eyebrow)</label>
                  <input type="text" value={whyEyebrow} onChange={(e) => setWhyEyebrow(e.target.value)} className="admin-input" />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>พาดหัวหลัก (Title)</label>
                  <input type="text" value={whyTitle} onChange={(e) => setWhyTitle(e.target.value)} className="admin-input" />
                </div>
              </div>

              <div className="admin-grid">
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อ 1: หัวข้อ</label>
                  <input type="text" value={why1Title} onChange={(e) => setWhy1Title(e.target.value)} className="admin-input" />
                  <textarea value={why1Desc} onChange={(e) => setWhy1Desc(e.target.value)} className="admin-input" rows="2" style={{ marginTop: '8px' }}></textarea>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อ 2: หัวข้อ</label>
                  <input type="text" value={why2Title} onChange={(e) => setWhy2Title(e.target.value)} className="admin-input" />
                  <textarea value={why2Desc} onChange={(e) => setWhy2Desc(e.target.value)} className="admin-input" rows="2" style={{ marginTop: '8px' }}></textarea>
                </div>
              </div>

              <div className="admin-grid">
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>ข้อ 3: หัวข้อ</label>
                  <input type="text" value={why3Title} onChange={(e) => setWhy3Title(e.target.value)} className="admin-input" />
                  <textarea value={why3Desc} onChange={(e) => setWhy3Desc(e.target.value)} className="admin-input" rows="2" style={{ marginTop: '8px' }}></textarea>
                </div>
                <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                  <div style={{ width: '80px' }}>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: 'bold', marginBottom: '4px' }}>รูปประกอบ</label>
                    {whyImg && <img src={whyImg} style={{ width: '80px', height: '60px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #ccc' }} />}
                  </div>
                  <div style={{ flex: 1 }}>
                    <input type="file" accept={ACCEPT_IMAGE_TYPES} onChange={(e) => handleSingleFileSelect(e.target.files?.[0], setWhyFile, e.target)} className="admin-input" />
                    <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#666' }}>รูปแนวตั้ง (JPG, PNG, WebP ไม่เกิน 5 MB)</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '1.2rem', margin: '0 0 16px 0', borderBottom: '1px solid #eee', paddingBottom: '8px' }}>✉️ ตั้งค่าการรับข้อความติดต่อ</h2>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '250px' }}>
                <p style={{ margin: '4px 0 0 0', fontSize: '14px', color: '#666' }}>ระบบข้อความได้ถูกอัปเกรดแล้ว! ตอนนี้ข้อความจากลูกค้าจะถูกบันทึกและแสดงในแท็บ <b>&ldquo;📩 กล่องข้อความ&rdquo;</b> ด้านบนโดยตรง ไม่ต้องใช้อีเมลหรือยืนยัน FormSubmit อีกต่อไป</p>
              </div>
            </div>
          </div>
          
          <button type="submit" disabled={savingBanner} className="admin-btn admin-btn-primary" style={{ opacity: savingBanner ? 0.5 : 1, width: '100%', padding: '12px', fontSize: '1.1rem' }}>
            {savingBanner ? 'กำลังบันทึก...' : '💾 บันทึกการตั้งค่าหน้าเว็บ (ส่วนบน & มาตรฐาน)'}
          </button>
        </form>
          </div>
        </div>
      )}

      {activeTab === 'listings' && (
        <div className="admin-layout">
          <div className="admin-form-col">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', borderBottom: '1px solid #eee', paddingBottom: '16px' }}>
              <h1 style={{ fontSize: '1.5rem', margin: 0 }}>
                {mode === 'edit' ? '✏️ แก้ไขข้อมูลแปลงที่ดิน' : '🏠 เพิ่มแปลงที่ดินใหม่'}
              </h1>
              {mode === 'edit' && (
                <button onClick={handleCreateNew} style={{ background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>
                  + สร้างแปลงใหม่
                </button>
              )}
            </div>

            <form onSubmit={handleSubmit}>
          
          <div className="admin-grid">
            <div>
              <label>หัวข้อประกาศ <span style={{color:'red'}}>*</span></label>
              <input type="text" name="title" required value={form.title} onChange={handleChange} className="admin-input" />
            </div>
            <div>
              <label>จังหวัด <span style={{color:'red'}}>*</span></label>
              <input type="text" name="prov" required value={form.prov} onChange={handleChange} className="admin-input" />
            </div>
            <div>
              <label>ทำเล / ย่าน <span style={{color:'red'}}>*</span></label>
              <input type="text" name="area" required value={form.area} onChange={handleChange} className="admin-input" />
            </div>
          </div>

          <div style={{ background: '#f9fafb', padding: '16px', borderRadius: '8px', border: '1px solid #eee', marginBottom: '16px' }}>
            <label style={{ display: 'block', marginBottom: '12px', fontWeight: 'bold' }}>ประเภทที่ดิน (เลือกได้มากกว่า 1 ข้อ)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              {typeOptions.map(opt => {
                const isChecked = Array.isArray(form.type) ? form.type.includes(opt.id) : (form.type || '').includes(opt.id);
                return (
                  <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', background: isChecked ? '#d1fae5' : 'white', padding: '6px 12px', borderRadius: '20px', border: isChecked ? '1px solid #10b981' : '1px solid #ccc', fontSize: '14px' }}>
                    <input type="checkbox" checked={isChecked} onChange={() => handleTypeToggle(opt.id)} style={{ display: 'none' }} />
                    {opt.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div style={{ background: '#f9fafb', padding: '16px', borderRadius: '8px', border: '1px solid #eee', marginBottom: '16px' }}>
            <h3 style={{ margin: '0 0 12px 0' }}>ขนาดพื้นที่</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '16px' }}>
              <div><label>ไร่</label><input type="number" name="rai" value={form.rai} onChange={handleChange} className="admin-input" min="0" /></div>
              <div><label>งาน</label><input type="number" name="ngan" value={form.ngan} onChange={handleChange} className="admin-input" min="0" max="3" /></div>
              <div><label>ตารางวา</label><input type="number" name="wa" value={form.wa} onChange={handleChange} className="admin-input" min="0" max="99" /></div>
            </div>
            {(() => {
              const wa = (Number(form.rai) || 0) * 400 + (Number(form.ngan) || 0) * 100 + (Number(form.wa) || 0);
              return wa > 0 ? (
                <div style={{ marginTop: '8px', fontSize: '13px', color: '#6b7280' }}>
                  📐 รวมทั้งสิ้น <b>{wa.toLocaleString('th-TH')}</b> ตารางวา
                </div>
              ) : null;
            })()}
          </div>

          <div style={{ background: '#f9fafb', padding: '16px', borderRadius: '8px', border: '1px solid #eee', marginBottom: '16px' }}>
            <h3 style={{ margin: '0 0 12px 0' }}>ราคาที่ดิน</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
              <div>
                <label style={{ fontWeight: 'bold' }}>ราคาต่อตารางวา (บาท)</label>
                <input 
                  type="number" 
                  name="ppw" 
                  placeholder="กรอกราคาต่อ ตร.ว. (บาท)" 
                  value={form.ppw} 
                  onChange={handleChange} 
                  className="admin-input" 
                />
                {form.ppw !== '' && form.ppw != null && (
                  <span style={{ fontSize: '12px', color: '#10b981', display: 'block', marginTop: '4px', fontWeight: 'bold' }}>
                    {Number(form.ppw).toLocaleString('th-TH')} บ./ตร.ว.
                  </span>
                )}
              </div>

              <div>
                <label style={{ fontWeight: 'bold' }}>
                  ราคาต่อไร่ (บาท) <span style={{ fontSize: '12px', color: '#10b981', fontWeight: 'normal' }}>(คำนวณอัตโนมัติ)</span>
                </label>
                <input 
                  type="number" 
                  name="ppr" 
                  placeholder="คำนวณอัตโนมัติ (หรือกรอกได้)" 
                  value={form.ppr} 
                  onChange={handleChange} 
                  className="admin-input" 
                />
                {form.ppr !== '' && form.ppr != null && (
                  <span style={{ fontSize: '12px', color: '#10b981', display: 'block', marginTop: '4px', fontWeight: 'bold' }}>
                    {Number(form.ppr).toLocaleString('th-TH')} บ./ไร่
                    {Number(form.ppr) >= 1000000 ? ` (${(Number(form.ppr) / 1000000).toLocaleString('th-TH', { maximumFractionDigits: 2 })} ล้านบาท)` : ''}
                  </span>
                )}
              </div>

              <div>
                <label style={{ fontWeight: 'bold' }}>
                  ราคารวม (บาท) <span style={{ fontSize: '12px', color: '#b45309', fontWeight: 'normal' }}>(คำนวณอัตโนมัติ)</span>
                </label>
                <input 
                  type="number" 
                  name="total" 
                  placeholder="คำนวณอัตโนมัติ (หรือกรอกเอง)" 
                  value={form.total} 
                  onChange={handleChange} 
                  className="admin-input" 
                />
                {form.total !== '' && form.total != null && (
                  <span style={{ fontSize: '12px', color: '#b45309', display: 'block', marginTop: '4px', fontWeight: 'bold' }}>
                    รวม {Number(form.total).toLocaleString('th-TH')} บาท
                    {Number(form.total) >= 1000000 ? ` (${(Number(form.total) / 1000000).toLocaleString('th-TH', { maximumFractionDigits: 2 })} ล้านบาท)` : ''}
                  </span>
                )}
              </div>
            </div>

            <div style={{ marginTop: '16px', padding: '10px 14px', background: '#ecfdf5', border: '1px solid #10b981', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 'bold', color: '#065f46', fontSize: '0.95rem' }}>
                <span style={{ fontSize: '1.2rem' }}>🤝</span> รับนายหน้า · ต่อรองราคาได้
              </span>
              <span style={{ background: '#10b981', color: 'white', fontSize: '0.75rem', padding: '3px 10px', borderRadius: '12px', fontWeight: 'bold' }}>
                แสดงบนหน้าเว็บทุกแปลง
              </span>
            </div>
          </div>

          <div className="admin-grid">
            <div><label>เอกสารสิทธิ์</label><input type="text" name="deed" value={form.deed} onChange={handleChange} className="admin-input" /></div>
            <div><label>ถนนทางเข้า</label><input type="text" name="road" value={form.road} onChange={handleChange} className="admin-input" /></div>
            <div><label>สาธารณูปโภค</label><input type="text" name="util" value={form.util} onChange={handleChange} className="admin-input" /></div>
            <div><label>หน้ากว้าง / พื้นที่</label><input type="text" name="front" value={form.front} onChange={handleChange} className="admin-input" /></div>
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label>จุดเด่น (คั่นด้วยเครื่องหมายจุลภาค ,)</label>
            <input type="text" name="feat" value={form.feat} onChange={handleChange} className="admin-input" />
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label>ลิงก์ Google Maps (ถ้ามี)</label>
            <input type="url" name="map_url" placeholder="https://maps.app.goo.gl/..." value={form.map_url} onChange={handleChange} className="admin-input" />
          </div>

          <div className="admin-grid">
            <div style={{ border: '2px dashed #ccc', padding: '24px', borderRadius: '8px', textAlign: 'center', gridColumn: '1 / -1' }}>
              <label style={{ display: 'block', marginBottom: '12px', fontSize: '1.1rem', fontWeight: 'bold' }}>รูปภาพหลัก {mode === 'create' && <span style={{color:'red'}}>*</span>}</label>
              
              {(imageFile || (mode === 'edit' && form.img)) && (
                <div style={{ position: 'relative', width: '100%', maxWidth: '600px', margin: '0 auto 16px', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 4px 6px rgba(0,0,0,0.1)' }}>
                  <img src={imageFile ? URL.createObjectURL(imageFile) : form.img} style={{ width: '100%', height: 'auto', maxHeight: '400px', objectFit: 'cover', display: 'block' }} />
                  {imageFile && <span style={{ position: 'absolute', top: '12px', left: '12px', background: '#10b981', color: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 'bold' }}>รูปใหม่ที่เพิ่งเลือก</span>}
                </div>
              )}
              
              <label style={{ cursor: 'pointer', display: 'inline-block', background: '#f3f4f6', border: '1px solid #d1d5db', padding: '10px 20px', borderRadius: '6px', fontSize: '15px' }}>
                {imageFile || form.img ? 'เปลี่ยนรูปภาพหลัก' : 'เลือกรูปภาพหลัก'}
                <input type="file" accept={ACCEPT_IMAGE_TYPES} required={mode === 'create' && !imageFile} onChange={(e) => handleSingleFileSelect(e.target.files?.[0], setImageFile, e.target)} style={{ display: 'none' }} />
              </label>
              <p style={{ margin: '8px 0 0 0', fontSize: '12px', color: '#666' }}>รองรับเฉพาะไฟล์ JPG, PNG, WebP ขนาดไม่เกิน 5 MB</p>
            </div>

            <div style={{ border: '2px dashed #ccc', padding: '16px', borderRadius: '8px', textAlign: 'center', gridColumn: '1 / -1' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>รูปประกอบอื่นๆ (แกลลอรี่)</label>
              
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'center', marginBottom: '16px' }}>
                {/* รูปเก่าจากฐานข้อมูล */}
                {mode === 'edit' && form.gallery && form.gallery.map((url, i) => (
                  <div key={`old-${i}`} style={{ position: 'relative' }}>
                    <img src={url} style={{ width: '80px', height: '80px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #ddd' }} />
                    <button type="button" onClick={() => setForm(prev => ({ ...prev, gallery: prev.gallery.filter((_, idx) => idx !== i) }))} style={{ position: 'absolute', top: '-6px', right: '-6px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '50%', width: '20px', height: '20px', cursor: 'pointer', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>✕</button>
                  </div>
                ))}
                
                {/* รูปใหม่ที่กำลังจะอัปโหลด */}
                {galleryFiles && galleryFiles.map((file, i) => (
                  <div key={`new-${i}`} style={{ position: 'relative' }}>
                    <img src={URL.createObjectURL(file)} style={{ width: '80px', height: '80px', objectFit: 'cover', borderRadius: '4px', border: '2px solid #10b981' }} />
                    <button type="button" onClick={() => setGalleryFiles(prev => prev.filter((_, idx) => idx !== i))} style={{ position: 'absolute', top: '-6px', right: '-6px', background: '#ef4444', color: 'white', border: 'none', borderRadius: '50%', width: '20px', height: '20px', cursor: 'pointer', fontSize: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>✕</button>
                    <span style={{ position: 'absolute', bottom: '2px', left: '50%', transform: 'translateX(-50%)', background: 'rgba(16, 185, 129, 0.9)', color: 'white', fontSize: '10px', padding: '2px 4px', borderRadius: '4px', whiteSpace: 'nowrap' }}>ใหม่</span>
                  </div>
                ))}
              </div>

              <label style={{ cursor: 'pointer', display: 'inline-block', background: '#f3f4f6', border: '1px solid #d1d5db', padding: '8px 16px', borderRadius: '6px', fontSize: '14px' }}>
                + เลือกรูปเพิ่ม
                <input type="file" accept={ACCEPT_IMAGE_TYPES} multiple onChange={(e) => handleGalleryFileSelect(e.target.files, e.target)} style={{ display: 'none' }} />
              </label>
              <p style={{ margin: '8px 0 0 0', fontSize: '12px', color: '#666' }}>รองรับเฉพาะ JPG, PNG, WebP ขนาดไม่เกิน 5 MB ต่อรูป (สูงสุด 10 รูปต่อครั้ง)</p>
            </div>
          </div>

          <div style={{ marginTop: '24px' }}>
            <button type="submit" disabled={loading} className={`admin-btn ${mode === 'edit' ? 'admin-btn-edit' : 'admin-btn-primary'}`} style={{ width: '100%', fontSize: '1.1rem' }}>
              {loading ? 'กำลังบันทึกข้อมูล...' : mode === 'edit' ? 'บันทึกการแก้ไข' : 'เพิ่มข้อมูลที่ดิน'}
            </button>
          </div>
            </form>
          </div>

          {/* ขวา: รายการที่มีอยู่ */}
          <div className="admin-list-col">
        <h2 style={{ margin: '0 0 16px 0', borderBottom: '1px solid #eee', paddingBottom: '12px' }}>📋 แปลงที่ดินในระบบ ({listings.length})</h2>
        <div style={{ overflowY: 'auto', flex: 1, paddingRight: '8px' }}>
          {listings.map(l => (
            <div key={l.id} className="admin-list-item">
              <img src={l.img} style={{ width: '80px', height: '60px', objectFit: 'cover', borderRadius: '4px', background: '#e5e7eb' }} />
              <div style={{ flex: 1, overflow: 'hidden' }}>
                <h4 style={{ margin: '0 0 4px 0', fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.title}</h4>
                <p style={{ margin: '0 0 8px 0', fontSize: '12px', color: '#666' }}>{l.prov} · {l.area}</p>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => handleEdit(l)} style={{ flex: 1, padding: '4px', background: 'white', border: '1px solid #ccc', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>แก้ไข</button>
                  <button onClick={() => handleDelete(l.id)} style={{ padding: '4px 8px', background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}>ลบ</button>
                </div>
              </div>
            </div>
          ))}
          {listings.length === 0 && <p style={{ textAlign: 'center', color: '#888', marginTop: '24px' }}>ยังไม่มีข้อมูลในระบบ</p>}
        </div>
          </div>
        </div>
      )}

      {activeTab === 'inbox' && (
        <div className="admin-layout" style={{ maxWidth: '900px' }}>
          <div className="admin-form-col">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', borderBottom: '1px solid #eee', paddingBottom: '16px' }}>
              <h1 style={{ fontSize: '1.5rem', margin: 0 }}>📩 ข้อความจากลูกค้า</h1>
            </div>
            
            {inbox && inbox.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {inbox.map(msg => (
                  <div key={msg.id} style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '20px', background: '#fafafa', position: 'relative' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', borderBottom: '1px solid #eee', paddingBottom: '12px', gap: '12px' }}>
                      <strong style={{ fontSize: '1.1rem', color: '#111827' }}>{msg.name}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '0.85rem', color: '#6b7280' }}>{msg.date}</span>
                        {msg._source === 'contact_messages' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMessage(msg)}
                            style={{ padding: '4px 8px', background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
                          >
                            ลบ
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '24px', marginBottom: '12px', fontSize: '14px' }}>
                      <p style={{ margin: 0, color: '#4b5563' }}>📞 <a href={`tel:${msg.phone}`} style={{ color: '#2563eb', textDecoration: 'none' }}>{msg.phone}</a></p>
                      <p style={{ margin: 0, color: '#4b5563' }}>✉️ <a href={`mailto:${msg.email}`} style={{ color: '#2563eb', textDecoration: 'none' }}>{msg.email}</a></p>
                    </div>
                    {msg.subject && (
                      <p style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: 'bold', color: '#10b981' }}>📌 {msg.subject}</p>
                    )}
                    <div style={{ background: '#fff', padding: '16px', borderRadius: '6px', border: '1px solid #e5e7eb', fontSize: '15px', color: '#1f2937', whiteSpace: 'pre-wrap' }}>
                      {msg.message}
                    </div>
                    {msg.link && (
                      <div style={{ marginTop: '12px', fontSize: '13px' }}>
                        🔗 <a href={msg.link} target="_blank" rel="noreferrer" style={{ color: '#2563eb', textDecoration: 'none' }}>เปิดดูหน้าที่ลูกค้าสนใจ</a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '40px', background: '#f9fafb', borderRadius: '8px', border: '2px dashed #e5e7eb' }}>
                <p style={{ color: '#6b7280', fontSize: '1.1rem' }}>ยังไม่มีข้อความติดต่อจากลูกค้า</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
