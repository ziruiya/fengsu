-- 0016_perf_indexes.sql — 负载测试（scripts/loadtest.ts，演示数据 npm run db:demo）找到的慢点
--
-- 1. 外键缺索引、而热路径按它查的：
--    * booking_call_attempts(booking_id)：台账每行算拨打次数、详情页列拨打记录。没有索引时每行一次全表扫描（O(n²)）。
--    * booking_settlements(booking_id)：对応完了时 settlement_accrue 查「这单是否已有有效计提」，以及冲正/重算。
--    * price_quotes(price_book_id)：料金管理的版本列表数各版被引用件数、撤回前检查「未被引用」。
-- 2. bookings(shop_id, starts_at)：日报、收款方式汇总、时间表都按「本店 × 营业日内开始」取单；
--    原来只能走 (shop_id, status) 再逐行过滤，历史越长越慢。
-- 3. booking_payment_summary 视图：原写法 GROUP BY 全部预约，与台账/详情 JOIN 时先把全连锁所有单的收款聚合一遍
--    再连接（台账 46ms/次，且随历史线性变慢）。改为按单 LATERAL 汇总，列名、类型、含义不变，
--    查询条件可以下推到 bookings，只算需要的那几单。

CREATE INDEX booking_call_attempts_booking_idx ON booking_call_attempts (booking_id, called_at);
CREATE INDEX booking_settlements_booking_idx   ON booking_settlements (booking_id);
CREATE INDEX price_quotes_book_idx             ON price_quotes (price_book_id);
CREATE INDEX bookings_shop_starts_idx          ON bookings (shop_id, starts_at);

CREATE OR REPLACE VIEW booking_payment_summary AS
  SELECT b.id AS booking_id, b.shop_id, q.total_yen,
         x.received_yen, x.refunded_yen, (x.received_yen - x.refunded_yen)::int AS net_yen,
         CASE
           WHEN x.n = 0 THEN 'unpaid'
           WHEN x.refunded_yen > 0 AND x.received_yen - x.refunded_yen = 0 THEN 'refunded'
           WHEN x.received_yen - x.refunded_yen < q.total_yen THEN 'partial'
           WHEN x.received_yen - x.refunded_yen = q.total_yen THEN 'paid'
           ELSE 'over'
         END AS state
    FROM bookings b
    JOIN price_quotes q ON q.id = b.price_quote_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS n,
             coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'receive'), 0)::int AS received_yen,
             coalesce(sum(p.amount_yen) FILTER (WHERE p.kind = 'refund'), 0)::int  AS refunded_yen
        FROM booking_payments p WHERE p.booking_id = b.id
    ) x;
