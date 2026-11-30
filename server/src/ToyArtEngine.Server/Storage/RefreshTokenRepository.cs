using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>sessions</c>: one sign-in, i.e. one refresh-token family.</summary>
/// <param name="Id">UUIDv7.</param>
/// <param name="AccountId">The signed-in Account.</param>
/// <param name="CreatedAt">Sign-in time.</param>
/// <param name="RevokedAt">Sign-out or reuse-detection time, or null while active.</param>
internal sealed record SessionRecord(string Id, string AccountId, DateTimeOffset CreatedAt, DateTimeOffset? RevokedAt);

/// <summary>A row of <c>refresh_tokens</c>.</summary>
/// <param name="TokenHash">SHA-256 of the token bytes, lower-case hex (never the token, S3).</param>
/// <param name="SessionId">The Session it belongs to.</param>
/// <param name="CreatedAt">Issue time.</param>
/// <param name="ExpiresAt">Expiry time.</param>
/// <param name="UsedAt">When it was rotated, or null while unused.</param>
internal sealed record RefreshTokenRecord(string TokenHash, string SessionId, DateTimeOffset CreatedAt, DateTimeOffset ExpiresAt, DateTimeOffset? UsedAt);

/// <summary>What <see cref="RefreshTokenRepository.RotateAsync"/> did.</summary>
internal enum RefreshRotationOutcome
{
    /// <summary>The token was valid: marked used, the replacement stored.</summary>
    Rotated,

    /// <summary>No such token.</summary>
    Unknown,

    /// <summary>The token expired.</summary>
    Expired,

    /// <summary>The token's Session was revoked earlier.</summary>
    Revoked,

    /// <summary>The token was already used: the whole Session is now revoked (reuse detection).</summary>
    Reused,
}

/// <summary>The outcome of a rotation and the Session it concerned (null for <see cref="RefreshRotationOutcome.Unknown"/>).</summary>
/// <param name="Outcome">What happened.</param>
/// <param name="Session">The token's Session.</param>
internal sealed record RefreshRotation(RefreshRotationOutcome Outcome, SessionRecord? Session);

/// <summary>Sessions and refresh tokens (§8.4, §9.4). Rotation runs in one transaction; literal, parameterized SQL only (S1).</summary>
internal sealed class RefreshTokenRepository(SqliteDatabase database)
{
    /// <summary>Stores a new Session with its first refresh token (one transaction).</summary>
    public async Task CreateSessionAsync(SessionRecord session, RefreshTokenRecord firstToken, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(session);
        ArgumentNullException.ThrowIfNull(firstToken);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await using (var insert = connection.CreateCommand())
        {
            insert.Transaction = transaction;
            insert.CommandText = "INSERT INTO sessions (id, account_id, created_at, revoked_at) VALUES ($id, $accountId, $createdAt, $revokedAt);";
            SqliteValues.Add(insert, "$id", session.Id);
            SqliteValues.Add(insert, "$accountId", session.AccountId);
            SqliteValues.Add(insert, "$createdAt", SqliteValues.FormatTime(session.CreatedAt));
            SqliteValues.Add(insert, "$revokedAt", session.RevokedAt is { } revoked ? SqliteValues.FormatTime(revoked) : null);
            await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await InsertTokenAsync(connection, transaction, firstToken, cancellationToken).ConfigureAwait(false);
        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The Session with this id, or null (the access-token check, one indexed lookup).</summary>
    public async Task<SessionRecord?> FindSessionAsync(string sessionId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT id, account_id, created_at, revoked_at FROM sessions WHERE id = $id;";
        SqliteValues.Add(command, "$id", sessionId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? ReadSession(reader, 0) : null;
    }

    /// <summary>The refresh token with this hash, or null.</summary>
    public async Task<RefreshTokenRecord?> FindTokenAsync(string tokenHash, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT token_hash, session_id, created_at, expires_at, used_at FROM refresh_tokens WHERE token_hash = $hash;";
        SqliteValues.Add(command, "$hash", tokenHash);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? ReadToken(reader, 0) : null;
    }

    /// <summary>
    /// Rotates a presented token in one transaction (§9.4): a valid, unused, unexpired token of an
    /// active Session is marked used and <paramref name="newTokenHash"/> joins the same Session; an
    /// already-used token revokes its whole Session.
    /// </summary>
    public async Task<RefreshRotation> RotateAsync(
        string presentedHash, string newTokenHash, DateTimeOffset now, DateTimeOffset newExpiresAt, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        RefreshTokenRecord token;
        SessionRecord session;
        await using (var find = connection.CreateCommand())
        {
            find.Transaction = transaction;
            find.CommandText = """
                SELECT t.token_hash, t.session_id, t.created_at, t.expires_at, t.used_at, s.id, s.account_id, s.created_at, s.revoked_at
                FROM refresh_tokens t JOIN sessions s ON s.id = t.session_id WHERE t.token_hash = $hash;
                """;
            SqliteValues.Add(find, "$hash", presentedHash);
            await using var reader = await find.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
            if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
            {
                return new RefreshRotation(RefreshRotationOutcome.Unknown, null);
            }

            token = ReadToken(reader, 0);
            session = ReadSession(reader, 5);
        }

        if (session.RevokedAt is not null)
        {
            return new RefreshRotation(RefreshRotationOutcome.Revoked, session);
        }

        if (token.UsedAt is not null)
        {
            await RevokeAsync(connection, transaction, session.Id, now, cancellationToken).ConfigureAwait(false);
            await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
            return new RefreshRotation(RefreshRotationOutcome.Reused, session with { RevokedAt = now });
        }

        if (token.ExpiresAt <= now)
        {
            return new RefreshRotation(RefreshRotationOutcome.Expired, session);
        }

        await using (var markUsed = connection.CreateCommand())
        {
            markUsed.Transaction = transaction;
            markUsed.CommandText = "UPDATE refresh_tokens SET used_at = $now WHERE token_hash = $hash;";
            SqliteValues.Add(markUsed, "$hash", presentedHash);
            SqliteValues.Add(markUsed, "$now", SqliteValues.FormatTime(now));
            await markUsed.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }

        await InsertTokenAsync(connection, transaction, new RefreshTokenRecord(newTokenHash, session.Id, now, newExpiresAt, null), cancellationToken).ConfigureAwait(false);
        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
        return new RefreshRotation(RefreshRotationOutcome.Rotated, session);
    }

    /// <summary>Revokes a Session (sign-out); false when it does not exist or was already revoked.</summary>
    public async Task<bool> RevokeSessionAsync(string sessionId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        return await RevokeAsync(connection, null, sessionId, now, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Revokes the Session of a presented refresh token (logout by cookie); null when the token is unknown.</summary>
    public async Task<string?> RevokeSessionByTokenAsync(string tokenHash, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var token = await FindTokenAsync(tokenHash, cancellationToken).ConfigureAwait(false);
        if (token is null)
        {
            return null;
        }

        await RevokeSessionAsync(token.SessionId, now, cancellationToken).ConfigureAwait(false);
        return token.SessionId;
    }

    private static async Task<bool> RevokeAsync(
        SqliteConnection connection, SqliteTransaction? transaction, string sessionId, DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var revoke = connection.CreateCommand();
        revoke.Transaction = transaction;
        revoke.CommandText = "UPDATE sessions SET revoked_at = $now WHERE id = $id AND revoked_at IS NULL;";
        SqliteValues.Add(revoke, "$id", sessionId);
        SqliteValues.Add(revoke, "$now", SqliteValues.FormatTime(now));
        return await revoke.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) == 1;
    }

    private static async Task InsertTokenAsync(
        SqliteConnection connection, SqliteTransaction transaction, RefreshTokenRecord token, CancellationToken cancellationToken)
    {
        await using var insert = connection.CreateCommand();
        insert.Transaction = transaction;
        insert.CommandText = """
            INSERT INTO refresh_tokens (token_hash, session_id, created_at, expires_at, used_at)
            VALUES ($hash, $sessionId, $createdAt, $expiresAt, $usedAt);
            """;
        SqliteValues.Add(insert, "$hash", token.TokenHash);
        SqliteValues.Add(insert, "$sessionId", token.SessionId);
        SqliteValues.Add(insert, "$createdAt", SqliteValues.FormatTime(token.CreatedAt));
        SqliteValues.Add(insert, "$expiresAt", SqliteValues.FormatTime(token.ExpiresAt));
        SqliteValues.Add(insert, "$usedAt", token.UsedAt is { } used ? SqliteValues.FormatTime(used) : null);
        await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    private static SessionRecord ReadSession(SqliteDataReader reader, int first) => new(
        reader.GetString(first),
        reader.GetString(first + 1),
        SqliteValues.ParseTime(reader.GetString(first + 2)),
        SqliteValues.ParseOptionalTime(reader, first + 3));

    private static RefreshTokenRecord ReadToken(SqliteDataReader reader, int first) => new(
        reader.GetString(first),
        reader.GetString(first + 1),
        SqliteValues.ParseTime(reader.GetString(first + 2)),
        SqliteValues.ParseTime(reader.GetString(first + 3)),
        SqliteValues.ParseOptionalTime(reader, first + 4));
}
