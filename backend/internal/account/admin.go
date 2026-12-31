package account

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

// AdminUsername is the one account that opens the admin page.
const AdminUsername = "admin"

// NewAdminPassword makes the admin account, or gives the existing one a new password and signs it out
// everywhere. Only the hash is stored, so the password can be read here and nowhere else.
func (s *Service) NewAdminPassword(ctx context.Context) (string, error) {
	password := security.RandomText(24)
	hash, err := s.Passwords.Hash(ctx, password)
	if err != nil {
		return "", err
	}
	err = pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		q := s.Queries.WithTx(tx)
		id, err := q.SetAdminPassword(ctx, store.SetAdminPasswordParams{Username: AdminUsername, PasswordHash: hash})
		if err != nil {
			return err
		}
		return q.DeleteUserSessions(ctx, id)
	})
	if !errors.Is(err, pgx.ErrNoRows) {
		return password, err
	}
	// Its link gets a random tail, because nobody should send this account anything.
	const name = "Quản trị"
	id, err := s.create(ctx, name, "", func(q *store.Queries) (string, error) {
		return q.CreateAdminUser(ctx, store.CreateAdminUserParams{Username: AdminUsername, PasswordHash: hash, RecoveryHash: unusedRecoveryHash()})
	})
	if violated(err) != "" {
		return "", fmt.Errorf("the username %q belongs to an ordinary account", AdminUsername)
	}
	if err != nil {
		return "", err
	}
	_, err = s.Queries.UpdateProfile(ctx, store.UpdateProfileParams{UserID: id, Finish: true})
	return password, err
}
