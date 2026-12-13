-- 顧客情報は法人で共有し、一覧の収録には記録した店舗を使う。
ALTER TABLE customer_flags ADD COLUMN updated_shop_id uuid REFERENCES shops(id) ON DELETE SET NULL;
ALTER TABLE customer_notes ADD COLUMN shop_id uuid REFERENCES shops(id) ON DELETE SET NULL;

UPDATE customer_notes n
   SET shop_id = a.shop_id
  FROM audit_logs a JOIN shops s ON s.id = a.shop_id
 WHERE a.action = 'customer.note.add'
   AND a.target_type = 'customer_note'
   AND a.target_id = n.id::text
   AND s.corporation_id = n.corporation_id;
