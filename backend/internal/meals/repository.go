package meals

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

// Save inserts a meal log and its items in a single transaction so a
// failure partway through doesn't leave a meal_logs row with no items.
// title may be nil — GenerateMealTitle is best-effort (see Service.Save).
func (r *Repository) Save(ctx context.Context, userID int, slot string, title *string, items []LogItem, loggedAt *time.Time) (Log, error) {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return Log{}, err
	}
	defer tx.Rollback(ctx)

	log := Log{UserID: userID}
	err = tx.QueryRow(ctx, `
		INSERT INTO meal_logs (user_id, slot, title, logged_at, backdated)
		VALUES ($1, $2, $3, COALESCE($4, now()), $4::timestamptz IS NOT NULL)
		RETURNING id, user_id, logged_at, slot, title, backdated
	`, userID, slot, title, loggedAt).Scan(&log.ID, &log.UserID, &log.LoggedAt, &log.Slot, &log.Title, &log.Backdated)
	if err != nil {
		return Log{}, err
	}

	for _, item := range items {
		var savedItem LogItem
		err = tx.QueryRow(ctx, `
			INSERT INTO meal_log_items (meal_log_id, food_id, quantity, unit)
			VALUES ($1, $2, $3, $4)
			RETURNING id, food_id, quantity, unit
		`, log.ID, item.FoodID, item.Quantity, item.Unit).Scan(&savedItem.ID, &savedItem.FoodID, &savedItem.Quantity, &savedItem.Unit)
		if err != nil {
			return Log{}, err
		}
		log.Items = append(log.Items, savedItem)
	}

	if err := tx.Commit(ctx); err != nil {
		return Log{}, err
	}
	return log, nil
}

// ListByUserAndDateRange fetches meal logs (with items) for a user whose
// logged_at falls within [start, end).
func (r *Repository) ListByUserAndDateRange(ctx context.Context, userID int, start, end string) ([]Log, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, user_id, logged_at, slot, title, backdated
		FROM meal_logs
		WHERE user_id = $1 AND logged_at >= $2 AND logged_at < $3
		ORDER BY logged_at
	`, userID, start, end)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	logs := []Log{}
	for rows.Next() {
		var l Log
		if err := rows.Scan(&l.ID, &l.UserID, &l.LoggedAt, &l.Slot, &l.Title, &l.Backdated); err != nil {
			return nil, err
		}
		logs = append(logs, l)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	for i := range logs {
		items, err := r.itemsForLog(ctx, logs[i].ID)
		if err != nil {
			return nil, err
		}
		logs[i].Items = items
	}

	return logs, nil
}

func (r *Repository) itemsForLog(ctx context.Context, mealLogID int) ([]LogItem, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, food_id, quantity, unit
		FROM meal_log_items
		WHERE meal_log_id = $1
	`, mealLogID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []LogItem{}
	for rows.Next() {
		var item LogItem
		if err := rows.Scan(&item.ID, &item.FoodID, &item.Quantity, &item.Unit); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return items, nil
}

// Delete removes one of the user's meal logs; its items go with it via
// ON DELETE CASCADE on meal_log_items.meal_log_id. Scoping by user_id
// means another user's meal ID reads as "not found" rather than leaking
// that it exists.
func (r *Repository) Delete(ctx context.Context, userID, mealID int) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM meal_logs WHERE id = $1 AND user_id = $2`, mealID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrMealNotFound
	}
	return nil
}

// Update changes a meal's slot and item quantities, and deletes any of its
// items not listed in items — all in one transaction, so a bad item ID
// leaves the meal untouched.
func (r *Repository) Update(ctx context.Context, userID, mealID int, slot string, items []ItemUpdate) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	tag, err := tx.Exec(ctx, `UPDATE meal_logs SET slot = $1 WHERE id = $2 AND user_id = $3`, slot, mealID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrMealNotFound
	}

	keep := make([]int, 0, len(items))
	for _, item := range items {
		// meal_log_id in the WHERE stops an item ID from a different meal
		// being edited through this one.
		tag, err := tx.Exec(ctx, `
			UPDATE meal_log_items SET quantity = $1 WHERE id = $2 AND meal_log_id = $3
		`, item.Quantity, item.ID, mealID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrMealItemNotFound
		}
		keep = append(keep, item.ID)
	}

	if _, err := tx.Exec(ctx, `
		DELETE FROM meal_log_items WHERE meal_log_id = $1 AND NOT (id = ANY($2))
	`, mealID, keep); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

// SuggestionCounts returns how many different local days the user has
// logged meals on, and per slot their foods ranked by how many meals
// included them (latest use breaks ties), each with the quantity and unit
// from its latest use. tzOffsetMinutes follows JS getTimezoneOffset
// (UTC minus local).
func (r *Repository) SuggestionCounts(ctx context.Context, userID, tzOffsetMinutes int) (int, []SuggestionRow, error) {
	var days int
	if err := r.pool.QueryRow(ctx, `
		SELECT COUNT(DISTINCT ((logged_at AT TIME ZONE 'UTC') - make_interval(mins => $2))::date)
		FROM meal_logs WHERE user_id = $1
	`, userID, tzOffsetMinutes).Scan(&days); err != nil {
		return 0, nil, err
	}
	rows, err := r.pool.Query(ctx, `
		WITH used AS (
			-- Logs of a shared food count toward the user's own copy of it
			-- once they've made one, so suggestions use their version.
			SELECT ml.slot, COALESCE(c.id, mli.food_id) AS food_id,
				COUNT(DISTINCT ml.id) AS uses,
				MAX(ml.logged_at) AS last_at,
				(ARRAY_AGG(mli.quantity ORDER BY ml.logged_at DESC, ml.id DESC, mli.id DESC))[1] AS last_qty,
				(ARRAY_AGG(mli.unit ORDER BY ml.logged_at DESC, ml.id DESC, mli.id DESC))[1] AS last_unit
			FROM meal_log_items mli
			JOIN meal_logs ml ON ml.id = mli.meal_log_id
			LEFT JOIN foods c ON c.owner_user_id = $1 AND c.based_on_food_id = mli.food_id
			WHERE ml.user_id = $1
			GROUP BY ml.slot, COALESCE(c.id, mli.food_id)
		), ranked AS (
			SELECT *, ROW_NUMBER() OVER (PARTITION BY slot ORDER BY uses DESC, last_at DESC) AS rn
			FROM used
		)
		SELECT slot, food_id, last_qty, last_unit FROM ranked
		WHERE rn <= $2 ORDER BY slot, rn
	`, userID, SuggestionsPerSlot)
	if err != nil {
		return 0, nil, err
	}
	defer rows.Close()
	var out []SuggestionRow
	for rows.Next() {
		var s SuggestionRow
		if err := rows.Scan(&s.Slot, &s.FoodID, &s.Quantity, &s.Unit); err != nil {
			return 0, nil, err
		}
		out = append(out, s)
	}
	return days, out, rows.Err()
}

// FirstLogDay is the local date (YYYY-MM-DD) of the user's earliest meal,
// or nil when they have none. tzOffsetMinutes follows JS getTimezoneOffset.
func (r *Repository) FirstLogDay(ctx context.Context, userID, tzOffsetMinutes int) (*string, error) {
	var day *string
	err := r.pool.QueryRow(ctx, `
		SELECT to_char(MIN((logged_at AT TIME ZONE 'UTC') - make_interval(mins => $2)), 'YYYY-MM-DD')
		FROM meal_logs WHERE user_id = $1
	`, userID, tzOffsetMinutes).Scan(&day)
	return day, err
}
