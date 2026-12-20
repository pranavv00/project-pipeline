-- Independent of acknowledgement. An unconfirmed claim may already have reached Telegram.
ALTER TABLE alerts ADD COLUMN delivery_claimed_at timestamptz,
                   ADD COLUMN delivered_at timestamptz;
