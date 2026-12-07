CREATE UNIQUE INDEX "coding_metrics_history_weekly_key" ON "coding_metrics_history" USING btree ("student_id","platform","captured_at");
