package meals

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Runs against a real Postgres with migrations applied (user 1 present).
// Skipped unless TEST_DATABASE_URL is set; TRUNCATEs meal and food tables,
// so never point it at production.
func TestDB_BackdatedMealRoundTrips(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	var foodID int
	if err := pool.QueryRow(ctx, `INSERT INTO foods (name, calories, protein, carbs, fat, fiber, sodium, unit, unit_quantity, form, source)
		VALUES ('Rice', 130, 2.7, 28, 0.3, 0.4, 1, 'g', 100, 'solid', 'llm') RETURNING id`).Scan(&foodID); err != nil {
		t.Fatal(err)
	}
	r := NewRepository(pool)
	items := []LogItem{{FoodID: foodID, Quantity: 150, Unit: "g"}}

	at := time.Date(2026, 11, 29, 12, 0, 0, 0, time.FixedZone("PST", -8*3600))
	back, err := r.Save(ctx, 1, "lunch", nil, items, &at)
	if err != nil {
		t.Fatal(err)
	}
	if !back.Backdated || !back.LoggedAt.Equal(at) {
		t.Errorf("backdated save: backdated=%v at=%v", back.Backdated, back.LoggedAt)
	}

	now, err := r.Save(ctx, 1, "lunch", nil, items, nil)
	if err != nil {
		t.Fatal(err)
	}
	if now.Backdated || time.Since(now.LoggedAt) > time.Minute {
		t.Errorf("normal save: backdated=%v at=%v", now.Backdated, now.LoggedAt)
	}

	logs, err := r.ListByUserAndDateRange(ctx, 1, at.Add(-time.Hour).Format(time.RFC3339), at.Add(time.Hour).Format(time.RFC3339))
	if err != nil {
		t.Fatal(err)
	}
	if len(logs) != 1 || !logs[0].Backdated {
		t.Errorf("listed: %+v", logs)
	}
}

func TestDB_SuggestionsRankBySlot(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	insertFood := func(name string) int {
		var id int
		if err := pool.QueryRow(ctx, `INSERT INTO foods (name, calories, protein, carbs, fat, fiber, sodium, unit, unit_quantity, form, source)
			VALUES ($1, 100, 1, 1, 1, 0, 0, 'g', 100, 'solid', 'llm') RETURNING id`, name).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	rice, soup := insertFood("Rice"), insertFood("Soup")
	r := NewRepository(pool)
	day := func(d int) *time.Time { t := time.Date(2026, 11, d, 12, 0, 0, 0, time.UTC); return &t }
	// Rice at lunch on 3 days (latest 200 g), soup once.
	for i, d := range []int{25, 26, 27} {
		q := 150.0
		if i == 2 {
			q = 200
		}
		if _, err := r.Save(ctx, 1, "lunch", nil, []LogItem{{FoodID: rice, Quantity: q, Unit: "g"}}, day(d)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := r.Save(ctx, 1, "lunch", nil, []LogItem{{FoodID: soup, Quantity: 300, Unit: "g"}}, day(27)); err != nil {
		t.Fatal(err)
	}

	days, rows, err := r.SuggestionCounts(ctx, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if days != 3 {
		t.Errorf("days = %d, want 3", days)
	}
	if len(rows) != 2 || rows[0].FoodID != rice || rows[0].Quantity != 200 || rows[1].FoodID != soup {
		t.Errorf("rows = %+v", rows)
	}
}

func TestDB_SuggestionsUseTheUsersOwnCopy(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	var shared, copyID int
	if err := pool.QueryRow(ctx, `INSERT INTO foods (name, calories, protein, carbs, fat, fiber, sodium, unit, unit_quantity, form, source)
		VALUES ('Rice', 130, 2.7, 28, 0.3, 0.4, 1, 'g', 100, 'solid', 'llm') RETURNING id`).Scan(&shared); err != nil {
		t.Fatal(err)
	}
	r := NewRepository(pool)
	day := func(d int) *time.Time { t := time.Date(2026, 11, d, 12, 0, 0, 0, time.UTC); return &t }
	for _, d := range []int{24, 25} {
		if _, err := r.Save(ctx, 1, "lunch", nil, []LogItem{{FoodID: shared, Quantity: 150, Unit: "g"}}, day(d)); err != nil {
			t.Fatal(err)
		}
	}
	// The user then saves their own version of rice and logs that.
	if err := pool.QueryRow(ctx, `INSERT INTO foods (name, calories, protein, carbs, fat, fiber, sodium, unit, unit_quantity, form, source, owner_user_id, based_on_food_id)
		VALUES ('Rice', 120, 2.5, 27, 0.2, 0.4, 1, 'g', 100, 'solid', 'user', 1, $1) RETURNING id`, shared).Scan(&copyID); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Save(ctx, 1, "lunch", nil, []LogItem{{FoodID: copyID, Quantity: 180, Unit: "g"}}, day(26)); err != nil {
		t.Fatal(err)
	}

	_, rows, err := r.SuggestionCounts(ctx, 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].FoodID != copyID || rows[0].Quantity != 180 {
		t.Fatalf("want one suggestion for the user's own rice (%d, 180 g), got %+v", copyID, rows)
	}
}

func TestDB_FirstLogDay(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := pool.Exec(ctx, `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	r := NewRepository(pool)
	day, err := r.FirstLogDay(ctx, 1, 0)
	if err != nil || day != nil {
		t.Fatalf("no logs: day=%v err=%v", day, err)
	}
	var foodID int
	if err := pool.QueryRow(ctx, `INSERT INTO foods (name, calories, protein, carbs, fat, fiber, sodium, unit, unit_quantity, form, source)
		VALUES ('Rice', 130, 2.7, 28, 0.3, 0.4, 1, 'g', 100, 'solid', 'llm') RETURNING id`).Scan(&foodID); err != nil {
		t.Fatal(err)
	}
	items := []LogItem{{FoodID: foodID, Quantity: 100, Unit: "g"}}
	// 02:00 UTC on Nov 26 is still Nov 25 for a UTC-8 user (offset +480).
	early := time.Date(2026, 11, 26, 2, 0, 0, 0, time.UTC)
	later := time.Date(2026, 11, 28, 12, 0, 0, 0, time.UTC)
	for _, at := range []*time.Time{&later, &early} {
		if _, err := r.Save(ctx, 1, "lunch", nil, items, at); err != nil {
			t.Fatal(err)
		}
	}
	day, err = r.FirstLogDay(ctx, 1, 480)
	if err != nil || day == nil || *day != "2026-11-25" {
		t.Fatalf("want 2026-11-25, got %v (err %v)", day, err)
	}
}
