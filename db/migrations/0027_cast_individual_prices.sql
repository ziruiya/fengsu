CREATE TABLE cast_course_prices (
  cast_id     uuid NOT NULL REFERENCES casts(id) ON DELETE CASCADE,
  course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  amount_yen  int NOT NULL CHECK (amount_yen >= 0),
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cast_id, course_id)
);

CREATE TABLE cast_nomination_fees (
  cast_id     uuid NOT NULL REFERENCES casts(id) ON DELETE CASCADE,
  code        text NOT NULL CHECK (code IN ('free', 'photo', 'net', 'main')),
  amount_yen  int NOT NULL CHECK (code = 'free' OR amount_yen >= 0),
  updated_by  uuid REFERENCES users(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cast_id, code)
);
