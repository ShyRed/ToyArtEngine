using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Realtime;

/// <summary>DEV-22, M09 contract §12: <c>POST /api/auth/guest { persistent: false }</c> answers an Access Token without a refresh cookie.</summary>
public sealed class GuestNonPersistentTests
{
    [Fact]
    public async Task ANonPersistentGuestGetsAnAccessTokenButNoRefreshCookie()
    {
        await using var app = await EngineApp.StartAsync();
        using var http = app.CreateClient();
        var cancel = TestContext.Current.CancellationToken;

        using var response = await http.PostAsJsonAsync(
            new Uri("/api/auth/guest", UriKind.Relative), new Dictionary<string, object?> { ["persistent"] = false }, cancel);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.Null(AuthApi.RefreshSetCookie(response));
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancel));
        var token = json.RootElement.GetProperty("accessToken").GetString()!;
        Assert.True(json.RootElement.GetProperty("account").GetProperty("guest").GetBoolean());

        // The token works like any other: HTTP API and the realtime handshake.
        using var account = new HttpRequestMessage(HttpMethod.Get, new Uri("/api/account", UriKind.Relative));
        account.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var accountResponse = await http.SendAsync(account, cancel);
        Assert.Equal(HttpStatusCode.OK, accountResponse.StatusCode);

        await using var client = await RealtimeTestClient.ConnectAsync(app.Server);
        var welcome = await client.HelloAsync(token);
        Assert.Equal(json.RootElement.GetProperty("account").GetProperty("id").GetString(), welcome.AccountId);

        // Nothing to refresh: no cookie, no Session restore (204 like an anonymous page load).
        using var refresh = new HttpRequestMessage(HttpMethod.Post, new Uri("/api/auth/refresh", UriKind.Relative));
        refresh.Headers.Add("X-ToyArt-Csrf", "1");
        using var refreshResponse = await http.SendAsync(refresh, cancel);
        Assert.Equal(HttpStatusCode.NoContent, refreshResponse.StatusCode);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(true)]
    public async Task AGuestIsPersistentByDefault(bool? persistent)
    {
        await using var app = await EngineApp.StartAsync();
        using var http = app.CreateClient();
        var body = persistent is null ? new Dictionary<string, object?>() : new Dictionary<string, object?> { ["persistent"] = persistent };

        using var response = await http.PostAsJsonAsync(new Uri("/api/auth/guest", UriKind.Relative), body, TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.NotNull(AuthApi.RefreshSetCookie(response));
    }
}
