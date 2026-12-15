package repository

import (
	"context"
	"log"
	"os"
	"sync"
	"time"
	_ "time/tzdata" // lets QUEUE_TIMEZONE resolve on hosts without a zoneinfo database

	"github.com/jackc/pgx/v5"
)

// stationSerialDateSQL is the INSERT value for print_jobs.serial_date: the day of the serial
// that nextStationSerialTx just allocated. $2 must be the station ID.
const stationSerialDateSQL = `(SELECT serial_date FROM print_stations WHERE id = $2)`

var (
	queueLocationOnce sync.Once
	queueLocation     *time.Location
)

// QueueToday is the station's business day as YYYY-MM-DD. Serial and waiting numbers restart
// from 1 when it changes. It uses QUEUE_TIMEZONE (an IANA name such as Asia/Dhaka) when set,
// otherwise the server's local time zone.
func QueueToday() string {
	queueLocationOnce.Do(func() {
		queueLocation = time.Local
		if name := os.Getenv("QUEUE_TIMEZONE"); name != "" {
			loc, err := time.LoadLocation(name)
			if err != nil {
				log.Printf("invalid QUEUE_TIMEZONE %q, using server local time: %v", name, err)
				return
			}
			queueLocation = loc
		}
	})
	return time.Now().In(queueLocation).Format("2006-01-02")
}

// rolloverStationDayTx locks the station row and, when its serial day is over, starts a new
// day: every customer still in the queue or on the waiting list gets a new serial number from
// 1 (keeping their order), waiting numbers restart from 1 too, and the counters continue from
// there. It reports whether a rollover happened. Callers allocating numbers must call it
// first in the same transaction; it also takes the lock that serializes allocation.
func rolloverStationDayTx(ctx context.Context, tx pgx.Tx, stationID string) (bool, error) {
	today := QueueToday()

	var stale bool
	err := tx.QueryRow(
		ctx,
		`
		SELECT serial_date IS NULL OR serial_date < $2::date
		FROM print_stations
		WHERE id = $1
		FOR UPDATE
		`,
		stationID,
		today,
	).Scan(&stale)
	if err != nil || !stale {
		return false, err
	}

	jobs, err := tx.Exec(
		ctx,
		`
		WITH ranked AS (
			SELECT
				id,
				ROW_NUMBER() OVER (
					ORDER BY serial_date ASC NULLS FIRST, serial_number ASC, created_at ASC
				) AS rn
			FROM print_jobs
			WHERE station_id = $1
			  AND status IN ('QUEUED', 'CALLED', 'PRINTING', 'OWNER_ABSENT')
		)
		UPDATE print_jobs p
		SET serial_number = ranked.rn,
		    serial_date = $2::date,
		    updated_at = NOW()
		FROM ranked
		WHERE p.id = ranked.id
		`,
		stationID,
		today,
	)
	if err != nil {
		return false, err
	}

	waiting, err := tx.Exec(
		ctx,
		`
		WITH ranked AS (
			SELECT
				w.id,
				ROW_NUMBER() OVER (ORDER BY w.waiting_number ASC, w.created_at ASC) AS rn
			FROM waiting_list w
			INNER JOIN print_jobs p ON p.id = w.print_job_id
			WHERE p.station_id = $1
			  AND w.status = 'WAITING'
		)
		UPDATE waiting_list w
		SET waiting_number = ranked.rn
		FROM ranked
		WHERE w.id = ranked.id
		`,
		stationID,
	)
	if err != nil {
		return false, err
	}

	_, err = tx.Exec(
		ctx,
		`
		UPDATE print_stations
		SET serial_date = $2::date,
		    last_serial_number = $3,
		    last_waiting_number = $4,
		    updated_at = NOW()
		WHERE id = $1
		`,
		stationID,
		today,
		jobs.RowsAffected(),
		waiting.RowsAffected(),
	)
	if err != nil {
		return false, err
	}

	return true, nil
}

// RolloverStaleStations starts the new day for every station whose serial day is over and
// returns the IDs of the stations that were renumbered.
func (r *QueueRepository) RolloverStaleStations(ctx context.Context) ([]string, error) {
	rows, err := r.db.Query(
		ctx,
		`SELECT id FROM print_stations WHERE serial_date IS NULL OR serial_date < $1::date`,
		QueueToday(),
	)
	if err != nil {
		return nil, err
	}
	stationIDs, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}

	rolled := make([]string, 0, len(stationIDs))
	for _, stationID := range stationIDs {
		changed, err := r.rolloverStation(ctx, stationID)
		if err != nil {
			return rolled, err
		}
		if changed {
			rolled = append(rolled, stationID)
		}
	}
	return rolled, nil
}

func (r *QueueRepository) rolloverStation(ctx context.Context, stationID string) (bool, error) {
	tx, err := r.db.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer func() {
		_ = tx.Rollback(ctx)
	}()

	changed, err := rolloverStationDayTx(ctx, tx, stationID)
	if err != nil || !changed {
		return false, err
	}
	return true, tx.Commit(ctx)
}
