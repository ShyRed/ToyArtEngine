namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>project_members</c>.</summary>
/// <param name="ProjectId">The Project.</param>
/// <param name="AccountId">The member Account.</param>
/// <param name="Role">"editor" or "viewer".</param>
internal sealed record ProjectMemberRecord(string ProjectId, string AccountId, string Role);

/// <summary>Project memberships (§8.4, §9.6). Literal, parameterized SQL only (S1).</summary>
internal sealed class ProjectMemberRepository(SqliteDatabase database)
{
    /// <summary>The member role of an Account in a Project ("editor" or "viewer"), or null.</summary>
    public async Task<string?> FindRoleAsync(string projectId, string accountId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT role FROM project_members WHERE project_id = $projectId AND account_id = $accountId;";
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$accountId", accountId);
        return await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false) as string;
    }

    /// <summary>Every member of a Project, sorted by Account id.</summary>
    public async Task<IReadOnlyList<ProjectMemberRecord>> ListAsync(string projectId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT project_id, account_id, role FROM project_members WHERE project_id = $projectId ORDER BY account_id;";
        SqliteValues.Add(command, "$projectId", projectId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var members = new List<ProjectMemberRecord>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            members.Add(new ProjectMemberRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2)));
        }

        return members;
    }

    /// <summary>Adds an Account to a Project or changes its role.</summary>
    public async Task SetAsync(ProjectMemberRecord member, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(member);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO project_members (project_id, account_id, role) VALUES ($projectId, $accountId, $role)
            ON CONFLICT (project_id, account_id) DO UPDATE SET role = excluded.role;
            """;
        SqliteValues.Add(command, "$projectId", member.ProjectId);
        SqliteValues.Add(command, "$accountId", member.AccountId);
        SqliteValues.Add(command, "$role", member.Role);
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Removes an Account from a Project; false when it was no member.</summary>
    public async Task<bool> RemoveAsync(string projectId, string accountId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM project_members WHERE project_id = $projectId AND account_id = $accountId;";
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$accountId", accountId);
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) == 1;
    }
}
