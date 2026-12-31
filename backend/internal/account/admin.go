package account

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/tdatIT/dear2027/backend/internal/security"
	"github.com/tdatIT/dear2027/backend/internal/store"
)

// ResetPassword gives an ordinary account a new random password and signs it out everywhere. It is for the
// command line only: whoever runs it must know that the request really comes from the owner.
func (s *Service) ResetPassword(ctx context.Context, username string) (string, error) {
	u, err := s.Queries.GetUserByUsername(ctx, username)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return "", fmt.Errorf("no account has the username %q", username)
	case err != nil:
		return "", err
	case u.IsAdmin:
		return "", errors.New("this is the admin account; use: admin password")
	case u.GoogleSub != nil:
		return "", fmt.Errorf("%q signs in with Google and has no password", username)
	}
	password := security.RandomText(16)
	return password, s.setPassword(ctx, u.ID, password, nil)
}

// setPassword also ends every session of the user except the one to keep, if any.
func (s *Service) setPassword(ctx context.Context, userID, password string, keep []byte) error {
	hash, err := s.Passwords.Hash(ctx, password)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.Pool, func(tx pgx.Tx) error {
		return replacePassword(ctx, s.Queries.WithTx(tx), userID, hash, keep)
	})
}

// replacePassword belongs in a transaction. Reset links sent before stop working too.
func replacePassword(ctx context.Context, q *store.Queries, userID, hash string, keep []byte) error {
	if err := q.SetPassword(ctx, store.SetPasswordParams{ID: userID, PasswordHash: hash}); err != nil {
		return err
	}
	if err := q.DeletePasswordResets(ctx, userID); err != nil {
		return err
	}
	if keep == nil {
		return q.DeleteUserSessions(ctx, userID)
	}
	return q.DeleteOtherSessions(ctx, store.DeleteOtherSessionsParams{UserID: userID, Keep: keep})
}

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
