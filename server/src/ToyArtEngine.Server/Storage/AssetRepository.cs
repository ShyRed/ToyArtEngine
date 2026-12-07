using Microsoft.Data.Sqlite;

namespace ToyArtEngine.Server.Storage;

/// <summary>A row of <c>assets</c>: one uploaded file of a Project.</summary>
/// <param name="ProjectId">The Project.</param>
/// <param name="AssetId">The Asset ID, e.g. <c>texture.wood-crate</c>.</param>
/// <param name="Kind">"texture" or "mesh".</param>
/// <param name="MediaType">The stored media type.</param>
/// <param name="FileName">The lower-case file name.</param>
/// <param name="Sha256">Hex SHA-256 of the bytes (the blob name).</param>
/// <param name="Size">Size in bytes.</param>
/// <param name="Width">Image width (textures), or null.</param>
/// <param name="Height">Image height (textures), or null.</param>
/// <param name="CreatedBy">The uploading Account, or null once deleted.</param>
/// <param name="CreatedAt">Upload time.</param>
internal sealed record AssetRecord(
    string ProjectId,
    string AssetId,
    string Kind,
    string MediaType,
    string FileName,
    string Sha256,
    long Size,
    int? Width,
    int? Height,
    string? CreatedBy,
    DateTimeOffset CreatedAt);

/// <summary>Uploaded Assets (§8.4, §11). Literal, parameterized SQL only (S1).</summary>
internal sealed class AssetRepository(SqliteDatabase database)
{
    /// <summary>Stores a new Asset row; false when the Project already has that Asset ID.</summary>
    public async Task<bool> InsertAsync(AssetRecord asset, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(asset);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO assets (project_id, asset_id, kind, media_type, file_name, sha256, size, width, height, created_by, created_at)
            VALUES ($projectId, $assetId, $kind, $mediaType, $fileName, $sha256, $size, $width, $height, $createdBy, $createdAt);
            """;
        SqliteValues.Add(command, "$projectId", asset.ProjectId);
        SqliteValues.Add(command, "$assetId", asset.AssetId);
        SqliteValues.Add(command, "$kind", asset.Kind);
        SqliteValues.Add(command, "$mediaType", asset.MediaType);
        SqliteValues.Add(command, "$fileName", asset.FileName);
        SqliteValues.Add(command, "$sha256", asset.Sha256);
        SqliteValues.Add(command, "$size", asset.Size);
        SqliteValues.Add(command, "$width", asset.Width);
        SqliteValues.Add(command, "$height", asset.Height);
        SqliteValues.Add(command, "$createdBy", asset.CreatedBy);
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(asset.CreatedAt));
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

    /// <summary>Stores an Asset row, replacing the row with the same Project and Asset ID (Project Archive imports, M17 §11.3).</summary>
    public async Task UpsertAsync(AssetRecord asset, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(asset);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO assets (project_id, asset_id, kind, media_type, file_name, sha256, size, width, height, created_by, created_at)
            VALUES ($projectId, $assetId, $kind, $mediaType, $fileName, $sha256, $size, $width, $height, $createdBy, $createdAt)
            ON CONFLICT (project_id, asset_id) DO UPDATE SET
              kind = excluded.kind, media_type = excluded.media_type, file_name = excluded.file_name, sha256 = excluded.sha256,
              size = excluded.size, width = excluded.width, height = excluded.height, created_by = excluded.created_by,
              created_at = excluded.created_at;
            """;
        SqliteValues.Add(command, "$projectId", asset.ProjectId);
        SqliteValues.Add(command, "$assetId", asset.AssetId);
        SqliteValues.Add(command, "$kind", asset.Kind);
        SqliteValues.Add(command, "$mediaType", asset.MediaType);
        SqliteValues.Add(command, "$fileName", asset.FileName);
        SqliteValues.Add(command, "$sha256", asset.Sha256);
        SqliteValues.Add(command, "$size", asset.Size);
        SqliteValues.Add(command, "$width", asset.Width);
        SqliteValues.Add(command, "$height", asset.Height);
        SqliteValues.Add(command, "$createdBy", asset.CreatedBy);
        SqliteValues.Add(command, "$createdAt", SqliteValues.FormatTime(asset.CreatedAt));
        await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>The Asset with this id in a Project, or null.</summary>
    public async Task<AssetRecord?> FindAsync(string projectId, string assetId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT project_id, asset_id, kind, media_type, file_name, sha256, size, width, height, created_by, created_at
            FROM assets WHERE project_id = $projectId AND asset_id = $assetId;
            """;
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$assetId", assetId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        return await reader.ReadAsync(cancellationToken).ConfigureAwait(false) ? Read(reader) : null;
    }

    /// <summary>Every Asset of a Project, sorted by Asset ID.</summary>
    public async Task<IReadOnlyList<AssetRecord>> ListAsync(string projectId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT project_id, asset_id, kind, media_type, file_name, sha256, size, width, height, created_by, created_at
            FROM assets WHERE project_id = $projectId ORDER BY asset_id;
            """;
        SqliteValues.Add(command, "$projectId", projectId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        var assets = new List<AssetRecord>();
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            assets.Add(Read(reader));
        }

        return assets;
    }

    /// <summary>Deletes an Asset row; false when there was none.</summary>
    public async Task<bool> DeleteAsync(string projectId, string assetId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM assets WHERE project_id = $projectId AND asset_id = $assetId;";
        SqliteValues.Add(command, "$projectId", projectId);
        SqliteValues.Add(command, "$assetId", assetId);
        return await command.ExecuteNonQueryAsync(cancellationToken).ConfigureAwait(false) == 1;
    }

    /// <summary>True when any Asset row (of any Project) still references this blob hash.</summary>
    public async Task<bool> IsHashReferencedAsync(string sha256, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT EXISTS (SELECT 1 FROM assets WHERE sha256 = $sha256);";
        SqliteValues.Add(command, "$sha256", sha256);
        return Convert.ToInt64(await command.ExecuteScalarAsync(cancellationToken).ConfigureAwait(false), System.Globalization.CultureInfo.InvariantCulture) == 1;
    }

    private static AssetRecord Read(SqliteDataReader reader) => new(
        reader.GetString(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.GetString(3),
        reader.GetString(4),
        reader.GetString(5),
        reader.GetInt64(6),
        SqliteValues.GetOptionalInt32(reader, 7),
        SqliteValues.GetOptionalInt32(reader, 8),
        SqliteValues.GetOptionalString(reader, 9),
        SqliteValues.ParseTime(reader.GetString(10)));
}
