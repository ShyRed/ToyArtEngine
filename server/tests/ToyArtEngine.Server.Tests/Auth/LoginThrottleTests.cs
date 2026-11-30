using System.Net;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>Login throttling (§9.5, SEC-02): lockout after 5 failures with doubling backoff, reset on success.</summary>
public sealed class LoginThrottleTests(FakeClockHost host) : IClassFixture<FakeClockHost>
{
    private const string WrongPassword = "not the password";

    [Theory]
    [InlineData(4, null)]
    [InlineData(5, 30)]
    [InlineData(6, 60)]
    [InlineData(7, 120)]
    [InlineData(9, 480)]
    [InlineData(10, 900)]
    [InlineData(40, 900)]
    [InlineData(int.MaxValue, 900)]
    public void TheLockoutDoublesFromThirtySecondsUpToFifteenMinutes(int failures, int? seconds)
    {
        var throttle = new LoginThrottle(Options.Create(new ToyArtOptions()));

        Assert.Equal(seconds, (int?)throttle.LockoutDuration(failures)?.TotalSeconds);
    }

    [Fact]
    public void RetryAfterRoundsUpAndIsNullWhenUnlocked()
    {
        var now = DateTimeOffset.UtcNow;

        Assert.Null(LoginThrottle.RetryAfterSeconds(null, now));
        Assert.Null(LoginThrottle.RetryAfterSeconds(now, now));
        Assert.Equal(30, LoginThrottle.RetryAfterSeconds(now.AddSeconds(29.2), now));
        Assert.Equal(1, LoginThrottle.RetryAfterSeconds(now.AddMilliseconds(1), now));
    }

    [Fact]
    public async Task FiveFailuresLockTheAccountWithBackoffAndSuccessResetsIt()
    {
        var username = AuthApi.NewUsername();
        await host.RegisterAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);

        for (var attempt = 1; attempt <= 5; attempt++)
        {
            using var failed = await LoginAsync(username, WrongPassword);
            Assert.Equal(HttpStatusCode.Unauthorized, failed.StatusCode);
        }

        // Locked: even the right password is not checked.
        using var locked = await LoginAsync(username, AuthApi.GoodPassword);
        Assert.Equal(HttpStatusCode.TooManyRequests, locked.StatusCode);
        Assert.Equal("TAE8602", await AuthApi.CodeAsync(locked));
        Assert.Equal("30", Assert.Single(locked.Headers.GetValues("Retry-After")));
        Assert.Equal(30, (await AuthApi.JsonAsync(locked)).GetProperty("retryAfterSeconds").GetInt32());

        // The sixth failure locks for twice as long.
        host.Clock.Advance(TimeSpan.FromSeconds(31));
        using var sixth = await LoginAsync(username, WrongPassword);
        using var lockedLonger = await LoginAsync(username, AuthApi.GoodPassword);
        Assert.Equal(HttpStatusCode.Unauthorized, sixth.StatusCode);
        Assert.Equal("60", Assert.Single(lockedLonger.Headers.GetValues("Retry-After")));

        // After the lockout the right password signs in and resets the counter.
        host.Clock.Advance(TimeSpan.FromSeconds(61));
        using var success = await LoginAsync(username, AuthApi.GoodPassword);
        using var oneFailure = await LoginAsync(username, WrongPassword);
        using var notLocked = await LoginAsync(username, AuthApi.GoodPassword);
        Assert.Equal(HttpStatusCode.OK, success.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, oneFailure.StatusCode);
        Assert.Equal(HttpStatusCode.OK, notLocked.StatusCode);
    }

    [Fact]
    public async Task AnUnknownUsernameGetsTheSameAnswerAsAWrongPassword()
    {
        var username = AuthApi.NewUsername();
        await host.RegisterAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);

        using var wrongPassword = await LoginAsync(username, WrongPassword);
        using var unknownUser = await LoginAsync(AuthApi.NewUsername(), WrongPassword);

        Assert.Equal(HttpStatusCode.Unauthorized, wrongPassword.StatusCode);
        Assert.Equal(wrongPassword.StatusCode, unknownUser.StatusCode);
        Assert.Equal(
            await wrongPassword.Content.ReadAsStringAsync(TestContext.Current.CancellationToken),
            await unknownUser.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        Assert.Equal("TAE8601", await AuthApi.CodeAsync(unknownUser));
    }

    [Fact]
    public async Task ConcurrentFailuresEachCount()
    {
        var username = AuthApi.NewUsername();
        await host.RegisterAsync(username, AuthApi.GoodPassword, cancellationToken: TestContext.Current.CancellationToken);

        var failures = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => LoginAsync(username, WrongPassword)));
        foreach (var failure in failures)
        {
            failure.Dispose();
        }

        using var locked = await LoginAsync(username, AuthApi.GoodPassword);
        Assert.Equal(HttpStatusCode.TooManyRequests, locked.StatusCode);
        Assert.Equal("TAE8602", await AuthApi.CodeAsync(locked));
    }

    private async Task<HttpResponseMessage> LoginAsync(string username, string password)
    {
        using var client = AuthApi.RawClient(host);
        return await AuthApi.PostAsync(client, "/api/auth/login", new Dictionary<string, string> { ["username"] = username, ["password"] = password });
    }
}
