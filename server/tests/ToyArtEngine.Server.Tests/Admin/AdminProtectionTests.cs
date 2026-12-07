using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;
using static ToyArtEngine.Server.Tests.Admin.AdminTestKit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>SRV-18, SEC-14, M17 contract §7.1: admin routes need the admin role or an Admin API Key.</summary>
public sealed class AdminProtectionTests
{
    private static readonly string[] EditorRoles = ["editor"];

    [Fact]
    public async Task AnonymousRequestsAre401()
    {
        await using var app = await StartAsync();
        using var client = app.CreateClient();

        using var response = await GetAsync(client, "/api/admin/status");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8606", await CodeAsync(response));
    }

    [Fact]
    public async Task PlayersAndEditorsAre403AndAdminsAre200()
    {
        await using var app = await StartAsync();
        var (playerToken, _) = await RegisterAsync(app);
        var (adminToken, _) = await RegisterAsync(app, AdminUsername);
        var editorName = AuthApi.NewUsername();
        var (_, editorId) = await RegisterAsync(app, editorName);
        using var admin = Bearer(app, adminToken);
        using var setRoles = await admin.PutAsJsonAsync(
            new Uri($"/api/admin/accounts/{editorId}/roles", UriKind.Relative), new { roles = EditorRoles }, TestContext.Current.CancellationToken);
        setRoles.EnsureSuccessStatusCode();
        var editorToken = await LoginAsync(app, editorName);

        using var player = Bearer(app, playerToken);
        using var editor = Bearer(app, editorToken);
        using var asPlayer = await GetAsync(player, "/api/admin/status");
        using var asEditor = await GetAsync(editor, "/api/admin/rooms");
        using var asAdmin = await GetAsync(admin, "/api/admin/status");

        Assert.Equal(HttpStatusCode.Forbidden, asPlayer.StatusCode);
        Assert.Equal("TAE8607", await CodeAsync(asPlayer));
        Assert.Equal(HttpStatusCode.Forbidden, asEditor.StatusCode);
        Assert.Equal(HttpStatusCode.OK, asAdmin.StatusCode);
        Assert.Equal("no-store", asAdmin.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task AGuestIs403()
    {
        await using var app = await StartAsync();
        using var guest = Bearer(app, await Realtime.RealtimeTestClient.GuestTokenAsync(app));

        using var response = await GetAsync(guest, "/api/admin/audit");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task AnAdminApiKeyIs200AndShowsTheStatus()
    {
        await using var app = await StartAsync();
        using var client = WithKey(app);

        using var response = await GetAsync(client, "/api/admin/status");
        var status = await JsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(EngineVersion.Current, status.GetProperty("engineVersion").GetString());
        Assert.Equal(ToyArtEngine.Protocol.ProtocolInfo.Version, status.GetProperty("protocolVersion").GetInt32());
        Assert.Equal("Testing", status.GetProperty("environment").GetString());
        Assert.Equal("test", status.GetProperty("projectId").GetString());
        Assert.True(status.GetProperty("databaseBytes").GetInt64() > 0);
        Assert.Equal(JsonValueKind.Null, status.GetProperty("lastBackup").ValueKind);
        Assert.Equal(0, status.GetProperty("connections").GetInt32());
    }

    [Fact]
    public async Task AWrongKeyIs401Tae8511EvenWithAnAdminToken()
    {
        await using var app = await StartAsync();
        var (adminToken, _) = await RegisterAsync(app, AdminUsername);
        using var client = WithKey(app, "not-the-key-not-the-key-not-the-key-000");
        client.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", adminToken);

        using var response = await GetAsync(client, "/api/admin/status");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8511", await CodeAsync(response));
    }

    [Fact]
    public async Task AValidKeyWinsOverAPlayerToken()
    {
        await using var app = await StartAsync();
        var (playerToken, _) = await RegisterAsync(app);
        using var client = WithKey(app);
        client.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", playerToken);

        using var response = await GetAsync(client, "/api/admin/rooms");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task WrongKeysCountTowardTheAuthRateLimit()
    {
        await using var app = await EngineApp.StartAsync(settings: Settings(new Dictionary<string, string?> { ["ToyArt:RateLimits:AuthPerIpPerMinute"] = "2" }));
        using var wrong = WithKey(app, "not-the-key-not-the-key-not-the-key-000");
        using var right = WithKey(app);

        using var first = await GetAsync(wrong, "/api/admin/status");
        using var second = await GetAsync(wrong, "/api/admin/status");
        using var limited = await GetAsync(right, "/api/admin/status");

        Assert.Equal(HttpStatusCode.Unauthorized, first.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, second.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Equal("TAE8502", await CodeAsync(limited));
    }

    [Fact]
    public async Task AKeyOnANonAdminRouteIsIgnored()
    {
        await using var app = await StartAsync();
        using var client = WithKey(app);

        using var response = await GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8606", await CodeAsync(response));
    }

    [Fact]
    public async Task ADisabledAdminApiAnswersLikeAnUnknownPath()
    {
        await using var app = await StartAsync(new Dictionary<string, string?> { ["ToyArt:Admin:Enabled"] = "false" });
        using var client = WithKey(app);

        using var status = await GetAsync(client, "/api/admin/status");
        using var roles = await client.PutAsJsonAsync(new Uri("/api/admin/accounts/x/roles", UriKind.Relative), new { roles = Array.Empty<string>() }, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, status.StatusCode);
        Assert.Equal("TAE8505", await CodeAsync(status));
        Assert.Equal(HttpStatusCode.NotFound, roles.StatusCode);
        Assert.Equal("TAE8505", await CodeAsync(roles));
    }

    [Fact]
    public async Task MetricsAnswerPrometheusText()
    {
        await using var app = await StartAsync();
        using var client = WithKey(app);

        using var response = await GetAsync(client, "/api/admin/metrics");
        var text = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("text/plain; version=0.0.4; charset=utf-8", response.Content.Headers.ContentType?.ToString());
        Assert.Contains($"toyart_build_info{{protocol=\"{ToyArtEngine.Protocol.ProtocolInfo.Version}\",version=\"{EngineVersion.Current}\"}} 1\n", text, StringComparison.Ordinal);
        Assert.Contains("# TYPE toyart_uptime_seconds gauge\n", text, StringComparison.Ordinal);
        Assert.Contains("toyart_connections_open 0\n", text, StringComparison.Ordinal);
        Assert.Contains("# TYPE toyart_accounts_created_total counter\n", text, StringComparison.Ordinal);
    }

    private static async Task<string> LoginAsync(EngineApp app, string username)
    {
        using var http = app.CreateClient();
        using var response = await http.PostAsJsonAsync(
            new Uri("/api/auth/login", UriKind.Relative), new { username, password = AuthApi.GoodPassword }, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        return (await JsonAsync(response)).GetProperty("accessToken").GetString()!;
    }
}
