using System.Net;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.Sqlite;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>Refresh-token rotation, reuse detection, expiry, the cookie and the CSRF header (§9.4, S3).</summary>
public sealed class RefreshTokenTests(FakeClockHost host) : IClassFixture<FakeClockHost>
{
    [Fact]
    public async Task TheCookieIsHttpOnlyStrictSecureAndScopedToTheAuthRoutes()
    {
        using var client = AuthApi.RawClient(host);

        using var response = await AuthApi.PostAsync(client, "/api/auth/guest");

        var header = AuthApi.RefreshSetCookie(response);
        Assert.NotNull(header);
        Assert.Contains("httponly", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("samesite=strict", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("secure", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("path=/api/auth", header, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("max-age=2592000", header, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(43, AuthApi.RefreshCookie(response)!.Length);
    }

    [Fact]
    public async Task RefreshRotatesTheTokenAndTheOldOneIsRejected()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var first = AuthApi.RefreshCookie(guest)!;

        using var refreshed = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", first);
        var second = AuthApi.RefreshCookie(refreshed)!;
        var body = await AuthApi.JsonAsync(refreshed);
        using var replay = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", first);

        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
        Assert.NotEqual(first, second);
        Assert.StartsWith("tae1.", body.GetProperty("accessToken").GetString(), StringComparison.Ordinal);
        Assert.Equal(900, body.GetProperty("expiresIn").GetInt32());
        Assert.Equal(HttpStatusCode.Unauthorized, replay.StatusCode);
        Assert.Equal("TAE8608", await AuthApi.CodeAsync(replay));
    }

    [Fact]
    public async Task ReusingAUsedTokenRevokesTheWholeSession()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var accessToken = (await AuthApi.JsonAsync(guest)).GetProperty("accessToken").GetString()!;
        var stolen = AuthApi.RefreshCookie(guest)!;
        using var legitimate = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", stolen);
        var current = AuthApi.RefreshCookie(legitimate)!;

        using var reuse = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", stolen);
        using var afterReuse = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", current);
        using var authorized = AuthApi.RawClient(host, accessToken);
        using var account = await AuthApi.GetAsync(authorized, "/api/account");

        Assert.Equal(HttpStatusCode.Unauthorized, reuse.StatusCode);
        Assert.Equal("TAE8608", await AuthApi.CodeAsync(reuse));
        Assert.Equal("", AuthApi.RefreshCookie(reuse));
        Assert.Equal(HttpStatusCode.Unauthorized, afterReuse.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, account.StatusCode);
    }

    [Fact]
    public async Task AnExpiredTokenIsRejected()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var token = AuthApi.RefreshCookie(guest)!;

        host.Clock.Advance(TimeSpan.FromDays(30) + TimeSpan.FromSeconds(1));
        using var expired = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", token);

        Assert.Equal(HttpStatusCode.Unauthorized, expired.StatusCode);
        Assert.Equal("TAE8608", await AuthApi.CodeAsync(expired));
    }

    [Fact]
    public async Task ATokenJustBeforeExpiryStillRotates()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var token = AuthApi.RefreshCookie(guest)!;

        host.Clock.Advance(TimeSpan.FromDays(29));
        using var refreshed = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", token);

        Assert.Equal(HttpStatusCode.OK, refreshed.StatusCode);
    }

    [Fact]
    public async Task AnUnknownTokenIsRejectedAndAMissingOneFindsNoSession()
    {
        using var client = AuthApi.RawClient(host);

        using var unknown = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", "not-a-token");
        using var missing = await AuthApi.CookieCallAsync(client, "/api/auth/refresh");

        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Equal("TAE8608", await AuthApi.CodeAsync(unknown));
        Assert.Equal("", AuthApi.RefreshCookie(unknown));
        // No cookie at all: nothing to restore, answered 204 so an anonymous page load logs no failed request.
        Assert.Equal(HttpStatusCode.NoContent, missing.StatusCode);
        Assert.Null(AuthApi.RefreshSetCookie(missing));
    }

    [Fact]
    public async Task RefreshAndLogoutNeedTheCsrfHeader()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var token = AuthApi.RefreshCookie(guest)!;

        using var refresh = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", token, csrf: false);
        using var logout = await AuthApi.CookieCallAsync(client, "/api/auth/logout", token, csrf: false);
        using var stillValid = await AuthApi.CookieCallAsync(client, "/api/auth/refresh", token);

        Assert.Equal(HttpStatusCode.Forbidden, refresh.StatusCode);
        Assert.Equal("TAE8613", await AuthApi.CodeAsync(refresh));
        Assert.Equal(HttpStatusCode.Forbidden, logout.StatusCode);
        Assert.Equal("TAE8613", await AuthApi.CodeAsync(logout));
        Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);
    }

    [Fact]
    public async Task TheDatabaseStoresOnlyTheSha256OfEachToken()
    {
        using var client = AuthApi.RawClient(host);
        using var guest = await AuthApi.PostAsync(client, "/api/auth/guest");
        var token = AuthApi.RefreshCookie(guest)!;

        var hashes = StoredTokenHashes();

        Assert.Contains(Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token))), hashes);
        Assert.DoesNotContain(token, hashes);
    }

    private List<string> StoredTokenHashes()
    {
        using var connection = new SqliteConnection($"Data Source={host.DatabasePath};Pooling=False");
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT token_hash FROM refresh_tokens;";
        using var reader = command.ExecuteReader();
        var hashes = new List<string>();
        while (reader.Read())
        {
            hashes.Add(reader.GetString(0));
        }

        return hashes;
    }
}
