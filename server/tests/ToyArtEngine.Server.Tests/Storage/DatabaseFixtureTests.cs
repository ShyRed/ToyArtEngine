using System.Globalization;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Storage;

/// <summary>
/// QA-09 (§8.5): a database at every past migration level migrates to the current schema, and its
/// rows stay readable through the repositories. Every migration ships its <c>after-NNNN.sql</c>.
/// </summary>
public sealed partial class DatabaseFixtureTests
{
    private const string AdaId = "019ad4a0-0000-7000-8000-000000000001";
    private const string BramId = "019ad4a0-0000-7000-8000-000000000002";
    private const string GuestId = "019ad4a0-0000-7000-8000-000000000003";

    private static string FixtureFolder => Path.Combine(AppContext.BaseDirectory, "Fixtures", "Database");

    public static TheoryData<string> Fixtures()
    {
        var data = new TheoryData<string>();
        foreach (var file in Directory.GetFiles(FixtureFolder, "after-*.sql").Order(StringComparer.Ordinal))
        {
            data.Add(Path.GetFileName(file));
        }

        return data;
    }

    [Fact]
    public void TheNewestMigrationHasAFixture()
    {
        var newest = MigrationRunner.LoadEmbedded().Max(migration => migration.Version);

        Assert.True(
            File.Exists(Path.Combine(FixtureFolder, string.Create(CultureInfo.InvariantCulture, $"after-{newest:D4}.sql"))),
            string.Create(CultureInfo.InvariantCulture, $"Add Fixtures/Database/after-{newest:D4}.sql with the schema after migration {newest} and representative rows."));
        Assert.True(File.Exists(Path.Combine(FixtureFolder, "after-0000.sql")), "after-0000.sql (a new, empty database) is missing.");
    }

    [Theory]
    [MemberData(nameof(Fixtures))]
    public void AFixtureMigratesToTheSchemaOfAFreshDatabase(string fixture)
    {
        using var fresh = new TempDatabase();
        fresh.Runner().Run();
        using var migrated = new TempDatabase();
        migrated.Execute(File.ReadAllText(Path.Combine(FixtureFolder, fixture)));

        migrated.Runner().Run();

        Assert.Equal(Schema(fresh), Schema(migrated));
    }

    [Fact]
    public async Task TheRowsOfAfter0001StayReadableThroughTheRepositories()
    {
        var cancellationToken = TestContext.Current.CancellationToken;
        using var temp = new TempDatabase();
        temp.Execute(File.ReadAllText(Path.Combine(FixtureFolder, "after-0001.sql")));
        temp.Runner().Run();
        var database = temp.Database;

        var accounts = new AccountRepository(database);
        var ada = await accounts.FindByUsernameAsync("ada", cancellationToken);
        Assert.NotNull(ada);
        Assert.Equal(AdaId, ada.Id);
        Assert.Equal(["admin", "editor", "player"], ada.Roles);
        Assert.StartsWith("pbkdf2-sha256$600000$", ada.PasswordHash, StringComparison.Ordinal);
        var bram = await accounts.FindByIdAsync(BramId, cancellationToken);
        Assert.NotNull(bram);
        Assert.Equal(3, bram.FailedLogins);
        Assert.Equal(new DateTimeOffset(2026, 11, 30, 8, 21, 0, TimeSpan.Zero), bram.LockedUntil);
        var guest = await accounts.FindByIdAsync(GuestId, cancellationToken);
        Assert.NotNull(guest);
        Assert.Null(guest.Username);
        Assert.Equal("Guest-7K2Q", guest.DisplayName);
        Assert.Equal(BramId, await accounts.FindExternalLoginAsync("example-oauth", "ext-1", cancellationToken));

        var tokens = new RefreshTokenRepository(database);
        var session = await tokens.FindSessionAsync("019ad4a0-0000-7000-8000-0000000000a1", cancellationToken);
        Assert.NotNull(session);
        Assert.Equal(AdaId, session.AccountId);
        Assert.Null(session.RevokedAt);
        var revoked = await tokens.FindSessionAsync("019ad4a0-0000-7000-8000-0000000000a2", cancellationToken);
        Assert.NotNull(revoked?.RevokedAt);
        var usedToken = await tokens.FindTokenAsync(new string('1', 64), cancellationToken);
        Assert.NotNull(usedToken?.UsedAt);
        var activeToken = await tokens.FindTokenAsync(new string('2', 64), cancellationToken);
        Assert.NotNull(activeToken);
        Assert.Null(activeToken.UsedAt);

        var settings = await new AccountSettingsRepository(database).GetAsync(AdaId, "sandbox", cancellationToken);
        Assert.NotNull(settings);
        Assert.Contains("\"reduceMotion\": true", settings.Document, StringComparison.Ordinal);

        Assert.Equal("editor", await new ProjectMemberRepository(database).FindRoleAsync("sandbox", BramId, cancellationToken));

        var asset = await new AssetRepository(database).FindAsync("sandbox", "texture.wood-crate", cancellationToken);
        Assert.NotNull(asset);
        Assert.Equal((64, 32, 2048L), (asset.Width!.Value, asset.Height!.Value, asset.Size));
        Assert.True(await new AssetRepository(database).IsHashReferencedAsync(new string('4', 64), cancellationToken));

        var documents = new DocumentRepository(database);
        var playroom = await documents.GetLatestAsync("sandbox", "level.playroom", cancellationToken);
        Assert.NotNull(playroom);
        Assert.Equal(2, playroom.Revision);
        Assert.Contains("Playroom", playroom.Text, StringComparison.Ordinal);
        Assert.Equal(2, (await documents.HistoryAsync("sandbox", "level.playroom", cancellationToken)).Count);
        var listing = await documents.ListLatestAsync("sandbox", null, cancellationToken);
        Assert.Equal(["data.old-notes", "level.playroom"], listing.Select(revision => revision.AssetId));
        Assert.Null(listing[0].Text);
        Assert.Equal(["level.playroom"], (await documents.ListLatestAsync("sandbox", "level.", cancellationToken)).Select(revision => revision.AssetId));
    }

    /// <summary>Every schema object as "type name: sql" with comments, whitespace and IF NOT EXISTS normalized away.</summary>
    private static List<string> Schema(TempDatabase database) =>
        database.Column("SELECT type || ' ' || name || ': ' || COALESCE(sql, '') FROM sqlite_master ORDER BY type, name;")
            .Select(Normalize)
            .ToList();

    private static string Normalize(string sql)
    {
        var withoutComments = LineComment().Replace(sql, string.Empty);
        var collapsed = Whitespace().Replace(withoutComments, " ").Trim();
        return collapsed.Replace("IF NOT EXISTS ", string.Empty, StringComparison.Ordinal)
            .Replace("( ", "(", StringComparison.Ordinal)
            .Replace(" )", ")", StringComparison.Ordinal);
    }

    [GeneratedRegex("--[^\n]*")]
    private static partial Regex LineComment();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Whitespace();
}
