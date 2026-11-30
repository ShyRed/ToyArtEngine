using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>A host with an extra sign-in provider "fake" that links by an external id.</summary>
public sealed class FakeProviderHost : ToyArtTestHost
{
    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services => services.AddSingleton<IAuthProvider, FakeProvider>());
    }

    private sealed class FakeProvider : IAuthProvider
    {
        public string Name => "fake";

        public async ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken)
        {
            if (!request.Body.TryGetProperty("externalId", out var externalId) || externalId.ValueKind != JsonValueKind.String)
            {
                return AuthProviderResult.Failure("TAE8601");
            }

            return AuthProviderResult.Success(
                await request.Links.FindOrCreateAsync(Name, externalId.GetString()!, "Fake Person", cancellationToken));
        }
    }
}

/// <summary>The sign-in routes end to end (§9.7, SRV-08): guest, register, login, refresh, logout and providers.</summary>
public sealed partial class AuthFlowTests(FakeProviderHost host) : IClassFixture<FakeProviderHost>
{
    [Fact]
    public async Task AGuestGetsAGeneratedNameASessionAndACookie()
    {
        using var client = host.CreateClient();

        using var response = await AuthApi.PostAsync(client, "/api/auth/guest");
        var body = await AuthApi.JsonAsync(response);
        var account = body.GetProperty("account");

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Matches(GuestName(), account.GetProperty("displayName").GetString());
        Assert.True(account.GetProperty("guest").GetBoolean());
        Assert.Equal(JsonValueKind.Null, account.GetProperty("username").ValueKind);
        Assert.Equal(["player"], AuthApi.Strings(account.GetProperty("roles")));
        Assert.Matches("^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-", account.GetProperty("id").GetString());
        Assert.NotNull(AuthApi.RefreshCookie(response));
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task AGuestDisplayNameIsTrimmedAndChecked()
    {
        using var client = host.CreateClient();

        using var named = await AuthApi.PostAsync(client, "/api/auth/guest", new { displayName = "  Toy Pilot " });
        using var invalid = await AuthApi.PostAsync(client, "/api/auth/guest", new { displayName = new string('x', 33) });

        Assert.Equal("Toy Pilot", (await AuthApi.JsonAsync(named)).GetProperty("account").GetProperty("displayName").GetString());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
        Assert.Equal("TAE8605", await AuthApi.CodeAsync(invalid));
    }

    [Fact]
    public async Task RegisterLowerCasesTheUsernameAndSignsIn()
    {
        var username = AuthApi.NewUsername();
        var session = await host.RegisterAsync(username.ToUpperInvariant(), AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.AuthorizedClient(session.AccessToken);

        using var account = await AuthApi.GetAsync(client, "/api/account");
        var body = await AuthApi.JsonAsync(account);

        Assert.Equal(HttpStatusCode.OK, account.StatusCode);
        Assert.Equal(username, body.GetProperty("username").GetString());
        Assert.Equal(username, body.GetProperty("displayName").GetString());
        Assert.False(body.GetProperty("guest").GetBoolean());
    }

    [Fact]
    public async Task RegisterRejectsTakenAndInvalidUsernamesAndWeakPasswords()
    {
        var username = AuthApi.NewUsername();
        await host.RegisterAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.CreateClient();

        using var taken = await AuthApi.PostAsync(client, "/api/auth/register", new { username, password = AuthApi.GoodPassword });
        using var invalid = await AuthApi.PostAsync(client, "/api/auth/register", new { username = "a!", password = AuthApi.GoodPassword });
        using var weak = await AuthApi.PostAsync(client, "/api/auth/register", new { username = AuthApi.NewUsername(), password = "short" });
        using var empty = await AuthApi.PostAsync(client, "/api/auth/register");

        Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
        Assert.Equal("TAE8604", await AuthApi.CodeAsync(taken));
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
        Assert.Equal("username", (await AuthApi.JsonAsync(invalid)).GetProperty("problems")[0].GetProperty("path").GetString());
        Assert.Equal(HttpStatusCode.UnprocessableEntity, weak.StatusCode);
        Assert.Equal("TAE8603", await AuthApi.CodeAsync(weak));
        Assert.Equal("must have at least 10 characters", (await AuthApi.JsonAsync(weak)).GetProperty("problems")[0].GetProperty("message").GetString());
        Assert.Equal("TAE8605", await AuthApi.CodeAsync(empty));
    }

    [Fact]
    public async Task LoginWithTheRightPasswordStartsASessionAndAWrongOneFails()
    {
        var username = AuthApi.NewUsername();
        await host.RegisterAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);
        using var client = host.CreateClient();

        using var wrong = await AuthApi.PostAsync(client, "/api/auth/login", new { username, password = "wrong password" });
        var session = await host.LoginAsync(username, AuthApi.GoodPassword, client, TestContext.Current.CancellationToken);
        using var refreshed = await AuthApi.CookieCallAsync(client, "/api/auth/refresh");

        Assert.Equal(HttpStatusCode.Unauthorized, wrong.StatusCode);
        Assert.Equal("TAE8601", await AuthApi.CodeAsync(wrong));
        Assert.Equal(username, session.Account.GetProperty("username").GetString());
        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
    }

    [Fact]
    public async Task AnUnknownProviderIsNotFoundAndListsTheRegisteredOnes()
    {
        using var client = host.CreateClient();

        using var response = await AuthApi.PostAsync(client, "/api/auth/login", new { provider = "nope" });
        var body = await AuthApi.JsonAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("TAE8611", body.GetProperty("code").GetString());
        Assert.Contains("fake, password", body.GetProperty("detail").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task ACustomProviderSignsInThroughAccountLinks()
    {
        var externalId = Guid.NewGuid().ToString("N");
        using var client = host.CreateClient();

        using var first = await AuthApi.PostAsync(client, "/api/auth/login", new { provider = "fake", externalId });
        using var second = await AuthApi.PostAsync(client, "/api/auth/login", new { provider = "fake", externalId });
        using var failed = await AuthApi.PostAsync(client, "/api/auth/login", new { provider = "fake" });
        var account = (await AuthApi.JsonAsync(first)).GetProperty("account");

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(account.GetProperty("id").GetString(), (await AuthApi.JsonAsync(second)).GetProperty("account").GetProperty("id").GetString());
        Assert.Equal("Fake Person", account.GetProperty("displayName").GetString());
        Assert.False(account.GetProperty("guest").GetBoolean());
        Assert.StartsWith("fake.", account.GetProperty("username").GetString(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Unauthorized, failed.StatusCode);
    }

    [Fact]
    public async Task LogoutRevokesTheSessionAndClearsTheCookie()
    {
        using var raw = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(raw, "/api/auth/guest");
        var token = AuthApi.RefreshCookie(guest)!;
        var accessToken = (await AuthApi.JsonAsync(guest)).GetProperty("accessToken").GetString()!;

        using var logout = await AuthApi.CookieCallAsync(raw, "/api/auth/logout", token);
        using var refresh = await AuthApi.CookieCallAsync(raw, "/api/auth/refresh", token);
        using var client = host.AuthorizedClient(accessToken);
        using var account = await AuthApi.GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal("", AuthApi.RefreshCookie(logout));
        Assert.Equal(HttpStatusCode.Unauthorized, refresh.StatusCode);
        Assert.Equal("TAE8608", await AuthApi.CodeAsync(refresh));
        Assert.Equal(HttpStatusCode.Unauthorized, account.StatusCode);
    }

    [Fact]
    public async Task LogoutWithoutACookieStillAnswers204()
    {
        using var client = AuthApi.RawClient(host);

        using var response = await AuthApi.CookieCallAsync(client, "/api/auth/logout");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
    }

    [Fact]
    public async Task AccountRoutesNeedAnAccessToken()
    {
        using var client = host.CreateClient();

        using var response = await AuthApi.GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8606", await AuthApi.CodeAsync(response));
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("Bearer", Assert.Single(response.Headers.WwwAuthenticate).Scheme);
    }

    [GeneratedRegex("^Guest-[A-Z2-9]{4}$")]
    private static partial Regex GuestName();
}
