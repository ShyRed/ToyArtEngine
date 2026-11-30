namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>account_settings</c>: the Account's copy of the <c>settings</c> Data Document for one Project.</summary>
/// <param name="AccountId">The Account.</param>
/// <param name="ProjectId">The Project.</param>
/// <param name="Document">Canonical JSON of the settings document.</param>
/// <param name="UpdatedAt">Last upload time.</param>
internal sealed record AccountSettingsRecord(string AccountId, string ProjectId, string Document, DateTimeOffset UpdatedAt);

/// <summary>Account settings per Project (§8.4, §9.7). Literal, parameterized SQL only (S1).</summary>
internal sealed class AccountSettingsRepository(SqliteDatabase database)
{
    /// <summary>The stored settings of an Account for a Project, or null.</summary>
    public async Task<AccountSettingsRecord?> GetAsync(string accountId, string projectId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT account_id, project_id, document, updated_at FROM account_settings WHERE account_id = $accountId AND project_id = $projectId;";
        SqliteValues.Add(command, "$accountId", accountId);
        SqliteValues.Add(command, "$projectId", projectId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        if (!await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            return null;
        }

        return new AccountSettingsRecord(
            reader.GetString(0),
            reader.GetString(1),
            reader.GetString(2),
            SqliteValues.ParseTime(reader.GetString(3)));
    }

    /// <summary>Stores (inserts or replaces) the settings of an Account for a Project.</summary>
    public async Task PutAsync(AccountSettingsRecord settings, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(settings);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO account_settings (account_id, project_id, document, updated_at)
            VALUES ($accountId, $projectId, $document, $updatedAt)
            ON CONFLICT (account_id, project_id) DO UPDATE SET document = excluded.document, updated_at = excluded.updated_at;
            """;
        SqliteValues.Add(command, "$accountId", settings.AccountId);
        SqliteValues.Add(command, "$projectId", settings.ProjectId);
        SqliteValues.Add(command, "$document", settings.Document);
        SqliteValues.Add(command, "$updatedAt", SqliteValues.FormatTime(settings.UpdatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }
}
