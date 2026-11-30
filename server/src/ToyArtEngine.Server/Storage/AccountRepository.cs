using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>accounts</c>.</summary>
/// <param name="Id">UUIDv7, lower-case.</param>
/// <param name="Username">Lower-case username; null for guests.</param>
/// <param name="DisplayName">The display name.</param>
/// <param name="PasswordHash"><c>pbkdf2-sha256$…</c>; null for guests and external-only Accounts.</param>
/// <param name="Roles">Sorted roles.</param>
/// <param name="CreatedAt">Creation time.</param>
/// <param name="LastSeenAt">Last sign-in or refresh.</param>
/// <param name="FailedLogins">Consecutive failed password sign-ins.</param>
/// <param name="LockedUntil">End of the current lockout, or null.</param>
internal sealed record AccountRecord(
    string Id,
    string? Username,
    string DisplayName,
    string? PasswordHash,
    IReadOnlyList<string> Roles,
    DateTimeOffset CreatedAt,
    DateTimeOffset LastSeenAt,
    int FailedLogins = 0,
    DateTimeOffset? LockedUntil = null);

/// <summary>The outcome of <see cref="AccountRepository.UpgradeGuestAsync"/>.</summary>
internal enum GuestUpgradeOutcome
{
    /// <summary>The guest now has a username and password.</summary>
    Upgraded,

    /// <summary>No Account with that id.</summary>
    NotFound,

    /// <summary>The Account already has a username.</summary>
    NotAGuest,

    /// <summary>Another Account has the username.</summary>
    UsernameTaken,
}

/// <summary>Accounts and their external logins (§8.4). Literal, parameterized SQL only (S1); no caching.</summary>
internal sealed class AccountRepository(SqliteDatabase database)
{
    /// <summary>The Account with this id, or null.</summary>
    public async Task<AccountRecord?> FindByIdAsync(string id, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, display_name, password_hash, roles, created_at, last_seen_at, failed_logins, locked_until
            FROM accounts WHERE id = $id;
            """;
        SqliteValues.Add(command, "$id", id);
        return await ReadSingleAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The Account with this lower-case username, or null.</summary>
    public async Task<AccountRecord?> FindByUsernameAsync(string username, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT id, username, display_name, password_hash, roles, created_at, last_seen_at, failed_logins, locked_until
            FROM accounts WHERE username = $username;
            """;
        SqliteValues.Add(command, "$username", username);
        return await ReadSingleAsync(command, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Inserts a new Account; false when the username (or id) is taken.</summary>
    public async Task<bool> InsertAsync(AccountRecord account, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(account);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        BindInsert(command, account);
        try
        {
            await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
            return true;
        }
        catch (SqliteException exception) when (SqliteValues.IsConstraintViolation(exception))
        {
            return false;
        }
    }

    /// <summary>Gives a guest a username, password hash and display name in one transaction, keeping its id.</summary>
    public async Task<GuestUpgradeOutcome> UpgradeGuestAsync(
        string id, string username, string passwordHash, string displayName, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await using var find = connection.CreateCommand();
        find.Transaction = transaction;
        find.CommandText = "SELECT username FROM accounts WHERE id = $id;";
        SqliteValues.Add(find, "$id", id);
        var current = await find.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        if (current is null)
        {
            return GuestUpgradeOutcome.NotFound;
        }

        if (current is not DBNull)
        {
            return GuestUpgradeOutcome.NotAGuest;
        }

        await using var update = connection.CreateCommand();
        update.Transaction = transaction;
        update.CommandText = "UPDATE accounts SET username = $username, password_hash = $hash, display_name = $displayName WHERE id = $id;";
        SqliteValues.Add(update, "$id", id);
        SqliteValues.Add(update, "$username", username);
        SqliteValues.Add(update, "$hash", passwordHash);
        SqliteValues.Add(update, "$displayName", displayName);
        try
        {
            await update.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
        }
        catch (SqliteException exception) when (SqliteValues.IsConstraintViolation(exception))
        {
            return GuestUpgradeOutcome.UsernameTaken;
        }

        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
        return GuestUpgradeOutcome.Upgraded;
    }

    /// <summary>Sets the display name; false when there is no such Account.</summary>
    public Task<bool> UpdateDisplayNameAsync(string id, string displayName, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET display_name = $displayName WHERE id = $id;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$displayName", displayName);
        }, cancellationToken);

    /// <summary>Replaces the roles (stored sorted); false when there is no such Account.</summary>
    public Task<bool> SetRolesAsync(string id, IReadOnlyList<string> roles, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET roles = $roles WHERE id = $id;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$roles", SqliteValues.FormatRoles(roles));
        }, cancellationToken);

    /// <summary>Replaces the password hash (rehash after a sign-in with fewer iterations).</summary>
    public Task<bool> UpdatePasswordHashAsync(string id, string passwordHash, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET password_hash = $hash WHERE id = $id;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$hash", passwordHash);
        }, cancellationToken);

    /// <summary>A successful sign-in: resets the failure counter and lockout, updates <c>last_seen_at</c>.</summary>
    public Task<bool> RecordSignInAsync(string id, DateTimeOffset now, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET last_seen_at = $now, failed_logins = 0, locked_until = NULL WHERE id = $id;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$now", SqliteValues.FormatTime(now));
        }, cancellationToken);

    /// <summary>A refresh: updates <c>last_seen_at</c> only.</summary>
    public Task<bool> TouchAsync(string id, DateTimeOffset now, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET last_seen_at = $now WHERE id = $id;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$now", SqliteValues.FormatTime(now));
        }, cancellationToken);

    /// <summary>
    /// A failed password sign-in (§9.5): increments the counter in one statement, so concurrent
    /// failures each count, and returns the new count (0 when the Account does not exist).
    /// </summary>
    public async Task<int> IncrementFailedLoginsAsync(string id, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "UPDATE accounts SET failed_logins = failed_logins + 1 WHERE id = $id RETURNING failed_logins;";
        SqliteValues.Add(command, "$id", id);
        var count = await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false);
        return count is long value ? (int)value : 0;
    }

    /// <summary>
    /// Stores the lockout end that belongs to <paramref name="failedLogins"/> failures; skipped when a
    /// concurrent failure has moved the counter on (that one stores its own, longer lockout).
    /// </summary>
    public Task<bool> SetLockedUntilAsync(string id, int failedLogins, DateTimeOffset lockedUntil, CancellationToken cancellationToken) =>
        ExecuteUpdateAsync(command =>
        {
            command.CommandText = "UPDATE accounts SET locked_until = $lockedUntil WHERE id = $id AND failed_logins = $failed;";
            SqliteValues.Add(command, "$id", id);
            SqliteValues.Add(command, "$failed", failedLogins);
            SqliteValues.Add(command, "$lockedUntil", SqliteValues.FormatTime(lockedUntil));
        }, cancellationToken);


    /// <summary>The Account linked to (provider, externalId), or null.</summary>
    public async Task<string?> FindExternalLoginAsync(string provider, string externalId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT account_id FROM external_logins WHERE provider = $provider AND external_id = $externalId;";
        SqliteValues.Add(command, "$provider", provider);
        SqliteValues.Add(command, "$externalId", externalId);
        return await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
    }

    /// <summary>
    /// The Account linked to (provider, externalId); when none is, inserts <paramref name="newAccount"/>
    /// and the link in one transaction and returns its id.
    /// </summary>
    public async Task<string> FindOrCreateExternalAsync(string provider, string externalId, AccountRecord newAccount, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(newAccount);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        await using var find = connection.CreateCommand();
        find.Transaction = transaction;
        find.CommandText = "SELECT account_id FROM external_logins WHERE provider = $provider AND external_id = $externalId;";
        SqliteValues.Add(find, "$provider", provider);
        SqliteValues.Add(find, "$externalId", externalId);
        if (await find.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) is string existing)
        {
            return existing;
        }

        await using var insert = connection.CreateCommand();
        insert.Transaction = transaction;
        BindInsert(insert, newAccount);
        await insert.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);

        await using var link = connection.CreateCommand();
        link.Transaction = transaction;
        link.CommandText = "INSERT INTO external_logins (provider, external_id, account_id) VALUES ($provider, $externalId, $accountId);";
        SqliteValues.Add(link, "$provider", provider);
        SqliteValues.Add(link, "$externalId", externalId);
        SqliteValues.Add(link, "$accountId", newAccount.Id);
        await link.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);

        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
        return newAccount.Id;
    }

    /// <summary>Runs one prepared UPDATE; true when it changed exactly one row.</summary>
    private async Task<bool> ExecuteUpdateAsync(Action<SqliteCommand> prepare, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        prepare(command);
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) == 1;
    }

    private static void BindInsert(SqliteCommand command, AccountRecord account)
    {
        command.CommandText = """
            INSERT INTO accounts (id, username, display_name, password_hash, roles, created_at, last_seen_at, failed_logins, locked_until)
            VALUES ($id, $username, $displayName, $hash, $roles, $createdAt, $lastSeenAt, $failed, $lockedUntil);
            """;
        SqliteValues.Add(command, "$id", account.Id);
        SqliteValues.Add(command, "$username", account.Username);
        SqliteValues.Add(command, "$displayName", account.DisplayName);
        SqliteValues.Add(command, "$hash", account.PasswordHash);
        SqliteValues.Add(command, "$roles", SqliteValues.FormatRoles(account.Roles));
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(account.CreatedAt));
        SqliteValues.Add(command, "$lastSeenAt", SqliteValues.FormatTime(account.LastSeenAt));
        SqliteValues.Add(command, "$failed", account.FailedLogins);
        SqliteValues.Add(command, "$lockedUntil", account.LockedUntil is { } until ? SqliteValues.FormatTime(until) : null);
    }

    private static async Task<AccountRecord?> ReadSingleAsync(SqliteCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            return null;
        }

        return new AccountRecord(
            reader.GetString(0),
            SqliteValues.GetOptionalString(reader, 1),
            reader.GetString(2),
            SqliteValues.GetOptionalString(reader, 3),
            SqliteValues.ParseRoles(reader.GetString(4)),
            SqliteValues.ParseTime(reader.GetString(5)),
            SqliteValues.ParseTime(reader.GetString(6)),
            reader.GetInt32(7),
            SqliteValues.ParseOptionalTime(reader, 8));
    }
}
