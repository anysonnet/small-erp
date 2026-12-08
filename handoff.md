# SmallBiz ERP - Handoff Document

**วันที่อัปเดต:** 2026-12-08  
**ผู้ดูแล:** จิรวัฒน์ คัมภีรัญย์ (Life Hotel ร่องขุ่น)

---

## สถานะปัจจุบัน

ระบบ ERP สำหรับโรงแรมขนาดเล็ก พร้อมใช้งานพื้นฐานแล้ว  
เชื่อมต่อกับ **Supabase** และมีโค้ดบน GitHub

### ลิงก์สำคัญ

| รายการ | URL |
|--------|-----|
| GitHub Repo | https://github.com/anysonnet/small-erp |
| Supabase Project | https://yvvbmgdtjdagcfvlcqbi.supabase.co |
| Vercel (Protected) | https://small-erp-anybank-g-projects.vercel.app |
| GitHub Pages (แนะนำ) | https://anysonnet.github.io/small-erp/ |

---

## โครงสร้างฐานข้อมูล (Supabase)

ตารางที่สร้างแล้ว:
- `users`
- `customers`
- `rooms`
- `bookings`
- `sales`
- `expenses`
- `housekeeping`
- `inventory_items`
- `inventory_transactions`
- `invoices`
- `invoice_items`

**Triggers ที่ทำงานอัตโนมัติ:**
- อัปเดตสต็อกเมื่อมีการรับ/เบิกสินค้า
- เปลี่ยนสถานะห้องเมื่อ check-in / check-out
- อัปเดต `updated_at`

ไฟล์ SQL เต็ม: `supabase-schema.sql`

---

## Frontend

- Single-file HTML + Tailwind + Supabase JS Client
- หน้าที่มี:
  - แดชบอร์ด
  - ห้องพัก
  - การจอง
  - ลูกค้า
  - แม่บ้าน (Housekeeping)
  - สต็อก (Inventory)
  - ใบแจ้งหนี้ (Invoices)
  - รายรับ / รายจ่าย

**ข้อมูลเชื่อมต่อ Supabase:**
```js
const SUPABASE_URL = 'https://yvvbmgdtjdagcfvlcqbi.supabase.co';
const SUPABASE_KEY = 'sb_publishable_dIBPrFvdwRA3IzcJzIZEpQ_AngdAtoh';
```

---

## สิ่งที่ยังไม่ได้ทำ / แนะนำต่อ

1. **เปิด GitHub Pages** (ถ้ายังไม่เปิด)
   - Settings → Pages → Deploy from branch `main` / root

2. **ปิด Deployment Protection บน Vercel** (ถ้าต้องการใช้ Vercel)
   - Settings → Deployment Protection

3. **สร้างผู้ใช้สำหรับล็อกอิน** (ตอนนี้ยังไม่มีผู้ใช้เลย)
   - Supabase Dashboard → Authentication → Users → Add user (ติ๊ก Auto Confirm)
   - ปิดการสมัครเอง: Authentication → Sign In / Providers → ปิด "Allow new users to sign up"
     (ถ้าเปิดไว้ ใครก็สมัครผ่าน API แล้วเห็นข้อมูลทั้งหมดได้)

4. **เพิ่มฟีเจอร์**
   - ฟอร์มเพิ่ม/แก้ไขข้อมูล (CRUD)
   - รายงานสรุป / Export Excel
   - แจ้งเตือนสต็อกต่ำ

5. **ความปลอดภัย**
   - ปรับ RLS Policy ให้ละเอียดกว่านี้
   - ไม่ควรเปิด Publishable key ในโค้ดสาธารณะระยะยาว (ใช้ Environment Variable)

---

## ระบบล็อกอิน

- หน้าเว็บต้องล็อกอินด้วยอีเมล/รหัสผ่าน (Supabase Auth) ก่อนเห็นข้อมูล
- RLS อนุญาตเฉพาะ `authenticated` — ถ้าไม่ล็อกอินจะเห็นตารางว่าง
- ไม่มีปุ่มสมัครสมาชิกในหน้าเว็บ ผู้ดูแลต้องสร้างผู้ใช้เองใน Dashboard
- Supabase client ในโค้ดชื่อ `db` (ห้ามใช้ชื่อ `supabase` เพราะชนกับตัวแปร global ของไลบรารี)

## วิธี Deploy ใหม่

1. แก้ไฟล์ `index.html`
2. Push ขึ้น `main`
3. Vercel จะ deploy อัตโนมัติ
4. หรือเปิดผ่าน GitHub Pages

---

## หมายเหตุ

- ข้อมูลทั้งหมดอยู่ใน Supabase (ไม่ใช่ localStorage แล้ว)
- ระบบนี้เหมาะสำหรับโรงแรมขนาดเล็ก / ธุรกิจเล็ก
- สามารถขยายเป็น multi-user ได้เมื่อเพิ่ม Auth

**หากต้องการพัฒนาต่อ** ให้เปิด issue หรือติดต่อผู้ดูแล
