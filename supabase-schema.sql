-- Full Supabase schema with Housekeeping, Inventory, Invoices + Triggers
-- Run this in Supabase SQL Editor

-- See the complete file in the repo for full details.
-- Tables: users, customers, rooms, bookings, sales, expenses,
-- housekeeping, inventory_items, inventory_transactions,
-- invoices, invoice_items

-- Triggers included:
-- 1. Auto update stock on inventory transactions
-- 2. Sync room status from booking status
-- 3. Auto updated_at on housekeeping

-- RLS policies enabled for authenticated users