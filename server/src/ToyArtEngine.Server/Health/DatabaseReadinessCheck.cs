using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Health;

/// <summary>The built-in "database" check: migrations completed and <c>SELECT 1</c> succeeds (§7).</summary>
internal sealed class DatabaseReadinessCheck(MigrationRunner migrations, SqliteDatabase database) : IReadinessCheck
{
    /// <inheritdoc/>
    public string Name => "database";

    /// <inheritdoc/>
    public async ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken) =>
        migrations.Completed && await database.PingAsync(cancellationToken).ConfigureAwait(false);
}
