using Microsoft.Data.Sqlite;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Backups;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Assets;
using ToyArtEngine.Server.Tests.Projects;
using ToyArtEngine.Server.Tests.Realtime;
using Xunit;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>
/// The M17 exit criterion for backups (contract §17.1): a scheduled backup restores into a fresh server
/// with identical Accounts, Projects and Game World state.
/// </summary>
public sealed class BackupRestoreTests
{
    private static readonly string[] AllRoles = ["admin", "editor", "player"];

    [Fact]
    public async Task AScheduledBackupRestoresIntoAFreshServerWithIdenticalState()
    {
        var clock = new ManualTimeProvider();
        await using var source = new OperationsTestHost(new Dictionary<string, string?> { ["ToyArt:Backups:Enabled"] = "true" }, clock);

        // Accounts: registered (with roles), guest, and the editor that writes the content.
        var ada = await source.RegisterAsync("ada", "correct horse battery", "Ada", cancellationToken: TestContext.Current.CancellationToken);
        await source.GuestAsync(displayName: "Visitor", cancellationToken: TestContext.Current.CancellationToken);
        Assert.True(await source.Services.GetRequiredService<AccountRepository>().SetRolesAsync(ada.AccountId, AllRoles, TestContext.Current.CancellationToken));
        using var editor = await source.SignedInClientAsync();

        // A Project: saved documents (one with two revisions) and uploaded Assets.
        var level = ContentHttp.NewId("level");
        var revision = await ContentHttp.CreateAsync(editor.Client, level, 1);
        using (var update = await ContentHttp.PutDocumentAsync(editor.Client, level, ContentHttp.LevelBody(level, 2), ifMatch: revision))
        {
            Assert.Equal(200, (int)update.StatusCode);
        }

        await ContentHttp.CreateAsync(editor.Client, ContentHttp.NewId("data"), 3);
        foreach (var bytes in new[] { TestFiles.Png(8, 8), TestFiles.Png(16, 4) })
        {
            using var upload = await TestFiles.UploadAsync(editor.Client, TestFiles.NewFileName("png"), bytes);
            Assert.Equal(201, (int)upload.StatusCode);
        }

        // A Game World: entities, Edit Layer ops, Flags and a Player save.
        WriteGameWorld(source.DatabasePath, ada.AccountId);

        var tables = source.DumpTables();
        var blobs = source.DumpBlobs();
        var answers = await ProjectAnswersAsync(source, editor.AccountId);
        Assert.Equal(2, blobs.Count);

        // Six hours later the scheduler takes the backup.
        clock.Advance(TimeSpan.FromHours(6));
        var store = new BackupStore(source.BackupDirectory);
        await Eventually.TrueAsync(() => store.List().Count == 1, "the scheduled backup");
        var backup = store.List()[0];
        Assert.Equal(BackupTriggers.Scheduled, backup.Trigger);

        await using var restored = new OperationsTestHost(
            new Dictionary<string, string?> { ["ToyArt:Backups:RestoreFrom"] = Path.Combine(source.BackupDirectory, backup.Name) });
        _ = restored.Services; // Starts the host: restore, then migrations.

        Assert.Equal(tables, restored.DumpTables());
        Assert.Equal(blobs, restored.DumpBlobs());
        Assert.Equal(answers, await ProjectAnswersAsync(restored, editor.AccountId));
        Assert.Contains("ada", tables["accounts"].Single(row => row.Contains(ada.AccountId, StringComparison.Ordinal)), StringComparison.Ordinal);
        Assert.Equal(
            (2, 1, 1, 1, 3),
            (tables["edit_ops"].Count, tables["world_flags"].Count, tables["world_entities"].Count, tables["player_saves"].Count, tables["document_revisions"].Count));
    }

    private static void WriteGameWorld(string databasePath, string accountId)
    {
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = databasePath, Pooling = false, ForeignKeys = true }.ToString());
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO world_entities (world_id, stable_id, prefab, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, components, updated_at) VALUES
              ('level.playroom', 'crate-1', 'prefab.crate', 0, 0, 1.5, 0.25, 2.0, 0.0, 0.0, 0.0, 1.0, X'9192A677696E645570C4020102', '2026-12-01T09:00:00.0000000Z');
            INSERT INTO edit_ops (world_id, chunk_x, chunk_z, seq, kind, stable_id, prefab, x, y, z, qx, qy, qz, qw, components, author_account_id, created_at) VALUES
              ('level.playroom', 0, 0, 1, 'place', 'e-aaaaaaaaaaaaaaaa', 'prefab.crate', 3.0, 0.0, 4.0, 0.0, 0.0, 0.0, 1.0, X'90', $account, '2026-12-01T09:01:00.0000000Z'),
              ('level.playroom', -1, 2, 1, 'remove', 'lamp-1', '', NULL, NULL, NULL, NULL, NULL, NULL, NULL, X'90', NULL, '2026-12-01T09:03:00.0000000Z');
            INSERT INTO world_flags (world_id, name, value, updated_at) VALUES ('level.yard', 'bridge.built', 1, '2026-12-06T10:00:00.0000000Z');
            INSERT INTO player_saves (account_id, world_id, level, chunk_x, chunk_z, x, y, z, qx, qy, qz, qw, inventory, data, updated_at) VALUES
              ($account, 'level.playroom', 'level.playroom', -1, 0, 63.5, 0.0, 4.0, 0.0, 0.7071067811865476, 0.0, 0.7071067811865476, X'9292A66D6172626C650392A000', X'9192A57175657374C40101', '2026-12-01T09:04:00.0000000Z');
            """;
        command.Parameters.AddWithValue("$account", accountId);
        command.ExecuteNonQuery();
    }

    /// <summary>What the editor sees: the document list, every document, the Asset list, the Asset Manifest and every Asset's bytes.</summary>
    private static async Task<List<string>> ProjectAnswersAsync(OperationsTestHost host, string accountId)
    {
        using var client = host.ClientFor(accountId);
        var answers = new List<string>();
        var list = await client.GetStringAsync(new Uri(ContentHttp.DocumentsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        answers.Add(list);
        using var documents = System.Text.Json.JsonDocument.Parse(list);
        foreach (var document in documents.RootElement.GetProperty("documents").EnumerateArray())
        {
            answers.Add(await client.GetStringAsync(
                new Uri(ContentHttp.DocumentsRoute + "/" + document.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken));
        }

        var assets = await client.GetStringAsync(new Uri(ContentHttp.AssetsRoute, UriKind.Relative), TestContext.Current.CancellationToken);
        answers.Add(assets);
        answers.Add(await client.GetStringAsync(new Uri(ContentHttp.AssetsRoute + "/manifest", UriKind.Relative), TestContext.Current.CancellationToken));
        using var assetList = System.Text.Json.JsonDocument.Parse(assets);
        foreach (var asset in assetList.RootElement.GetProperty("assets").EnumerateArray())
        {
            var bytes = await client.GetByteArrayAsync(
                new Uri(ContentHttp.AssetsRoute + "/" + asset.GetProperty("id").GetString(), UriKind.Relative), TestContext.Current.CancellationToken);
            answers.Add(Convert.ToHexString(bytes));
        }

        return answers;
    }
}
