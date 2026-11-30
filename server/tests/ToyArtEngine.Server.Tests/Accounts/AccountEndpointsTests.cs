using System.Net;
using System.Text;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Accounts;

/// <summary>A host where the username "chief" becomes admin at sign-in (<c>Auth:Admins</c>).</summary>
public sealed class AdminHost() : ToyArtTestHost(new Dictionary<string, string?> { ["ToyArt:Auth:Admins:0"] = "Chief" })
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private TestSession? _admin;

    /// <summary>The admin's session (registered once per host).</summary>
    public async Task<TestSession> AdminAsync()
    {
        await _gate.WaitAsync(TestContext.Current.CancellationToken);
        try
        {
            return _admin ??= await RegisterAsync("chief", AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <inheritdoc/>
    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _gate.Dispose();
        }

        base.Dispose(disposing);
    }
}

/// <summary>The Account, settings and admin routes (§9.7, SRV-09, SEC-06).</summary>
public sealed class AccountEndpointsTests(AdminHost host) : IClassFixture<AdminHost>
{
    private static readonly string[] AdminRoles = ["admin"];
    private static readonly string[] EditorRoles = ["editor"];
    private static readonly string[] InvalidRoles = ["god"];

    // Sent with its keys out of order; stored and returned as canonical JSON (§9.7, §12).
    private const string Settings = """{"units":{"accessibility":{"reduceMotion":true}},"id":"settings","formatVersion":1,"type":"settings"}""";

    private const string StoredSettings =
        "{\n  \"type\": \"settings\",\n  \"formatVersion\": 1,\n  \"id\": \"settings\",\n  \"units\": {\n    \"accessibility\": {\n      \"reduceMotion\": true\n    }\n  }\n}\n";

    [Fact]
    public async Task UpgradeKeepsTheAccountIdAndItsSettings()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var guestClient = host.AuthorizedClient(guest.AccessToken);
        using var put = await PutSettingsAsync(guestClient, Settings);
        var username = AuthApi.NewUsername();

        using var upgrade = await AuthApi.PostAsync(guestClient, "/api/auth/upgrade", new { username, password = AuthApi.GoodPassword, displayName = "Pilot" });
        var body = await AuthApi.JsonAsync(upgrade);
        using var upgradedClient = host.AuthorizedClient(body.GetProperty("accessToken").GetString()!);
        using var settings = await AuthApi.GetAsync(upgradedClient, "/api/account/settings");
        using var oldToken = await AuthApi.GetAsync(guestClient, "/api/account");

        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.Equal(HttpStatusCode.OK, upgrade.StatusCode);
        Assert.Equal(guest.AccountId, body.GetProperty("account").GetProperty("id").GetString());
        Assert.False(body.GetProperty("account").GetProperty("guest").GetBoolean());
        Assert.Equal(username, body.GetProperty("account").GetProperty("username").GetString());
        Assert.Equal("Pilot", body.GetProperty("account").GetProperty("displayName").GetString());
        Assert.Equal(StoredSettings, await settings.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal(HttpStatusCode.Unauthorized, oldToken.StatusCode);
        var login = await host.LoginAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        Assert.Equal(guest.AccountId, login.AccountId);
    }

    [Fact]
    public async Task UpgradeNeedsAGuestAndAFreeUsername()
    {
        var registered = await host.RegisterAsync(AuthApi.NewUsername(), AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var registeredClient = host.AuthorizedClient(registered.AccessToken);
        using var guestClient = host.AuthorizedClient(guest.AccessToken);
        var takenName = registered.Account.GetProperty("username").GetString();

        using var notAGuest = await AuthApi.PostAsync(registeredClient, "/api/auth/upgrade", new { username = AuthApi.NewUsername(), password = AuthApi.GoodPassword });
        using var taken = await AuthApi.PostAsync(guestClient, "/api/auth/upgrade", new { username = takenName, password = AuthApi.GoodPassword });
        using var anonymous = await AuthApi.PostAsync(host.CreateClient(), "/api/auth/upgrade", new { username = AuthApi.NewUsername(), password = AuthApi.GoodPassword });

        Assert.Equal(HttpStatusCode.Conflict, notAGuest.StatusCode);
        Assert.Equal("TAE8609", await AuthApi.CodeAsync(notAGuest));
        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal("TAE8604", await AuthApi.CodeAsync(taken));
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
    }

    [Fact]
    public async Task TheDisplayNameCanBeChanged()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);

        using var renamed = await PatchAsync(client, """{"displayName":" Toy Maker "}""");
        using var control = await PatchAsync(client, "{\"displayName\":\"tab\\there\"}");
        using var empty = await PatchAsync(client, """{"displayName":"   "}""");

        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        Assert.Equal("Toy Maker", (await AuthApi.JsonAsync(renamed)).GetProperty("displayName").GetString());
        Assert.Equal("TAE8605", await AuthApi.CodeAsync(control));
        Assert.Equal("displayName", (await AuthApi.JsonAsync(empty)).GetProperty("problems")[0].GetProperty("path").GetString());
    }

    [Fact]
    public async Task SettingsAreEmptyUntilStoredAndThenReturnedAsCanonicalJson()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);

        using var none = await AuthApi.GetAsync(client, "/api/account/settings");
        using var put = await PutSettingsAsync(client, Settings);
        using var stored = await AuthApi.GetAsync(client, "/api/account/settings");

        Assert.Equal(HttpStatusCode.NoContent, none.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.Equal(HttpStatusCode.OK, stored.StatusCode);
        Assert.Equal("application/json", stored.Content.Headers.ContentType?.MediaType);
        Assert.Equal(StoredSettings, await stored.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
    }

    [Theory]
    [InlineData("[]")]
    [InlineData("not json")]
    [InlineData("""{"type":"level","formatVersion":1}""")]
    [InlineData("""{"type":"settings","formatVersion":0}""")]
    [InlineData("""{"type":"settings","formatVersion":1.5}""")]
    [InlineData("""{"type":"settings"}""")]
    [InlineData("""{"type":"settings","formatVersion":1,"units":{"__proto__":{}}}""")]
    [InlineData("""{"type":"settings","formatVersion":1,"big":9007199254740993}""")]
    public async Task InvalidSettingsAreRejected(string document)
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);

        using var response = await PutSettingsAsync(client, document);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("TAE8610", await AuthApi.CodeAsync(response));
    }

    [Fact]
    public async Task SettingsAboveSixteenKibibytesAreRejected()
    {
        var guest = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(guest.AccessToken);
        var padding = new string('x', 16 * 1024);

        using var response = await PutSettingsAsync(client, $$"""{"type":"settings","formatVersion":1,"pad":"{{padding}}"}""");

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("TAE8610", await AuthApi.CodeAsync(response));
    }

    [Fact]
    public async Task AdminsListedInOptionsGainTheAdminRoleAtSignIn()
    {
        var admin = await host.AdminAsync();

        Assert.Equal(["admin", "player"], AuthApi.Strings(admin.Account.GetProperty("roles")));
        Assert.Equal(["admin", "player"], AuthApi.Strings(AuthApi.TokenPayload(admin.AccessToken).GetProperty("roles")));
    }

    [Fact]
    public async Task AdminRoutesNeedTheAdminRole()
    {
        var player = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(player.AccessToken);

        using var response = await AuthApi.PutAsync(client, $"/api/admin/accounts/{player.AccountId}/roles", new { roles = AdminRoles });

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal("TAE8607", await AuthApi.CodeAsync(response));
    }

    [Fact]
    public async Task AnAdminSetsRolesThatReachTheTokenAtTheNextRefresh()
    {
        var admin = await host.AdminAsync();
        var target = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var adminClient = host.AuthorizedClient(admin.AccessToken);

        using var granted = await AuthApi.PutAsync(adminClient, $"/api/admin/accounts/{target.AccountId}/roles", new { roles = EditorRoles });
        using var refreshed = await AuthApi.CookieCallAsync(target.Client, "/api/auth/refresh");
        using var invalid = await AuthApi.PutAsync(adminClient, $"/api/admin/accounts/{target.AccountId}/roles", new { roles = InvalidRoles });
        using var unknown = await AuthApi.PutAsync(adminClient, $"/api/admin/accounts/{Guid.CreateVersion7()}/roles", new { roles = Array.Empty<string>() });

        Assert.Equal(HttpStatusCode.OK, granted.StatusCode);
        Assert.Equal(["editor", "player"], AuthApi.Strings((await AuthApi.JsonAsync(granted)).GetProperty("roles")));
        Assert.Equal(["player"], AuthApi.Strings(AuthApi.TokenPayload(target.AccessToken).GetProperty("roles")));
        var newToken = (await AuthApi.JsonAsync(refreshed)).GetProperty("accessToken").GetString()!;
        Assert.Equal(["editor", "player"], AuthApi.Strings(AuthApi.TokenPayload(newToken).GetProperty("roles")));
        Assert.Equal("TAE8605", await AuthApi.CodeAsync(invalid));
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal("TAE8612", await AuthApi.CodeAsync(unknown));
    }

    [Fact]
    public async Task AnAdminManagesProjectMembers()
    {
        var admin = await host.AdminAsync();
        var member = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(admin.AccessToken);
        var path = $"/api/admin/projects/{ToyArtTestHost.ProjectId}/members/{member.AccountId}";

        using var added = await AuthApi.PutAsync(client, path, new { role = "editor" });
        using var badRole = await AuthApi.PutAsync(client, path, new { role = "owner" });
        using var otherProject = await AuthApi.PutAsync(client, $"/api/admin/projects/other/members/{member.AccountId}", new { role = "viewer" });
        using var unknownAccount = await AuthApi.PutAsync(client, $"/api/admin/projects/{ToyArtTestHost.ProjectId}/members/{Guid.CreateVersion7()}", new { role = "viewer" });
        using var removed = await client.DeleteAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);
        using var removedAgain = await client.DeleteAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NoContent, added.StatusCode);
        Assert.Equal("TAE8605", await AuthApi.CodeAsync(badRole));
        Assert.Equal(HttpStatusCode.NotFound, otherProject.StatusCode);
        Assert.Equal("TAE8809", await AuthApi.CodeAsync(otherProject));
        Assert.Equal("TAE8612", await AuthApi.CodeAsync(unknownAccount));
        Assert.Equal(HttpStatusCode.NoContent, removed.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, removedAgain.StatusCode);
    }

    private static Task<HttpResponseMessage> PutSettingsAsync(HttpClient client, string document) =>
        client.PutAsync(
            new Uri("/api/account/settings", UriKind.Relative),
            new StringContent(document, Encoding.UTF8, "application/json"),
            TestContext.Current.CancellationToken);

    private static Task<HttpResponseMessage> PatchAsync(HttpClient client, string json) =>
        client.PatchAsync(
            new Uri("/api/account", UriKind.Relative),
            new StringContent(json, Encoding.UTF8, "application/json"),
            TestContext.Current.CancellationToken);
}
