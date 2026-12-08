using System.Buffers.Text;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary><c>tae1</c> access tokens (§9.4): MAC, key rotation, expiry, tampering and revoked Sessions.</summary>
public sealed class AccessTokenTests(ToyArtTestHost host) : IClassFixture<ToyArtTestHost>
{
    private static readonly DateTimeOffset Now = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);
    // Fixed keys keep every run on the same MACs, so a tamper assertion cannot pass or fail by the
    // luck of a random key.
    private static readonly byte[] KeyA = [.. Enumerable.Range(1, 32).Select(i => (byte)i)];
    private static readonly byte[] KeyB = [.. Enumerable.Range(101, 32).Select(i => (byte)i)];

    [Fact]
    public void AnIssuedTokenValidatesWithItsClaims()
    {
        var tokens = new AccessTokens(new SigningKeys(KeyA));

        var token = tokens.Issue("account-1", "session-1", ["editor", "player"], Now, TimeSpan.FromMinutes(15));
        var claims = tokens.Validate(token, Now);

        Assert.StartsWith("tae1.", token, StringComparison.Ordinal);
        Assert.NotNull(claims);
        Assert.Equal("account-1", claims.AccountId);
        Assert.Equal("session-1", claims.SessionId);
        Assert.Equal(["editor", "player"], claims.Roles);
        Assert.Equal(Now, claims.IssuedAt);
        Assert.Equal(Now.AddMinutes(15), claims.ExpiresAt);
    }

    [Fact]
    public void ThePayloadIsTheDocumentedJson()
    {
        var token = new AccessTokens(new SigningKeys(KeyA)).Issue("a", "s", ["player"], Now, TimeSpan.FromMinutes(15));

        var payload = Encoding.UTF8.GetString(Base64Url.DecodeFromChars(token.Split('.')[1]));

        Assert.Equal(
            $"{{\"v\":1,\"sub\":\"a\",\"sid\":\"s\",\"roles\":[\"player\"],\"iat\":{Now.ToUnixTimeSeconds()},\"exp\":{Now.AddMinutes(15).ToUnixTimeSeconds()}}}",
            payload);
        Assert.DoesNotContain('=', token);
    }

    [Fact]
    public void TheMacIsHmacSha256OverThePrefixedPayload()
    {
        var token = new AccessTokens(new SigningKeys(KeyA)).Issue("a", "s", ["player"], Now, TimeSpan.FromMinutes(15));
        var parts = token.Split('.');

        var expected = HMACSHA256.HashData(KeyA, Encoding.ASCII.GetBytes("tae1." + parts[1]));

        Assert.Equal(Base64Url.EncodeToString(expected), parts[2]);
    }

    [Fact]
    public void ThePreviousKeyStillValidatesButAnUnknownKeyDoesNot()
    {
        var oldToken = new AccessTokens(new SigningKeys(KeyA)).Issue("a", "s", ["player"], Now, TimeSpan.FromMinutes(15));

        Assert.NotNull(new AccessTokens(new SigningKeys(KeyB, previous: KeyA)).Validate(oldToken, Now));
        Assert.Null(new AccessTokens(new SigningKeys(KeyB)).Validate(oldToken, Now));
    }

    [Fact]
    public void ExpiredTokensAreRejectedAfterThirtySecondsOfSkew()
    {
        var tokens = new AccessTokens(new SigningKeys(KeyA));
        var token = tokens.Issue("a", "s", ["player"], Now, TimeSpan.FromMinutes(15));

        Assert.NotNull(tokens.Validate(token, Now.AddMinutes(15).AddSeconds(29)));
        Assert.Null(tokens.Validate(token, Now.AddMinutes(15).AddSeconds(30)));
    }

    [Fact]
    public void TamperedTokensAreRejected()
    {
        var tokens = new AccessTokens(new SigningKeys(KeyA));
        var token = tokens.Issue("a", "s", ["player"], Now, TimeSpan.FromMinutes(15));
        var parts = token.Split('.');
        var adminPayload = Base64Url.EncodeToString(Encoding.UTF8.GetBytes(
            $"{{\"v\":1,\"sub\":\"a\",\"sid\":\"s\",\"roles\":[\"admin\",\"player\"],\"iat\":{Now.ToUnixTimeSeconds()},\"exp\":{Now.AddMinutes(15).ToUnixTimeSeconds()}}}"));

        Assert.Null(tokens.Validate($"tae1.{adminPayload}.{parts[2]}", Now));
        Assert.Null(tokens.Validate($"tae2.{parts[1]}.{parts[2]}", Now));
        // Flip one bit of the MAC itself. Rewriting its last characters is no tamper when they
        // already decode to the same bits (the final character carries only 4 of them).
        var macBytes = Base64Url.DecodeFromChars(parts[2]);
        macBytes[0] ^= 0x01;
        Assert.Null(tokens.Validate($"tae1.{parts[1]}.{Base64Url.EncodeToString(macBytes)}", Now));
        Assert.Null(tokens.Validate($"tae1.{parts[1]}", Now));
        Assert.Null(tokens.Validate(token + ".extra", Now));
        Assert.Null(tokens.Validate("", Now));
        Assert.Null(tokens.Validate("tae1..", Now));
    }

    [Fact]
    public void ACorrectlySignedPayloadWithTheWrongVersionIsRejected()
    {
        var payload = Base64Url.EncodeToString(Encoding.UTF8.GetBytes(
            $"{{\"v\":2,\"sub\":\"a\",\"sid\":\"s\",\"roles\":[],\"iat\":0,\"exp\":{Now.AddHours(1).ToUnixTimeSeconds()}}}"));
        var mac = Base64Url.EncodeToString(HMACSHA256.HashData(KeyA, Encoding.ASCII.GetBytes("tae1." + payload)));

        Assert.Null(new AccessTokens(new SigningKeys(KeyA)).Validate($"tae1.{payload}.{mac}", Now));
    }

    [Fact]
    public async Task AValidTokenAuthenticatesARequest()
    {
        var session = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var client = AuthApi.RawClient(host, session.AccessToken);

        using var response = await AuthApi.GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task ATokenOfARevokedSessionIsRejectedAtOnce()
    {
        var session = await host.GuestAsync(cancellationToken: TestContext.Current.CancellationToken);
        using var logout = await AuthApi.CookieCallAsync(session.Client, "/api/auth/logout");
        using var client = AuthApi.RawClient(host, session.AccessToken);

        using var response = await AuthApi.GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8606", await AuthApi.CodeAsync(response));
        Assert.Equal("Bearer", Assert.Single(response.Headers.WwwAuthenticate).Scheme);
    }

    [Fact]
    public async Task ATokenSignedWithAnotherKeyIsRejected()
    {
        var forged = new AccessTokens(new SigningKeys(KeyB)).Issue("a", "s", ["admin", "player"], DateTimeOffset.UtcNow, TimeSpan.FromMinutes(15));
        using var client = AuthApi.RawClient(host, forged);

        using var response = await AuthApi.GetAsync(client, "/api/account");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("TAE8606", await AuthApi.CodeAsync(response));
    }
}
