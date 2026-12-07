using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using ToyArtEngine.Server.Tests.Auth;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Admin;

/// <summary>Shared setup of the admin API tests: an app with an admin username, an Admin API Key and sign-in helpers.</summary>
internal static class AdminTestKit
{
    /// <summary>The username that becomes admin at sign-in.</summary>
    public const string AdminUsername = "chief";

    /// <summary>The configured Admin API Key's name.</summary>
    public const string KeyName = "ops";

    /// <summary>The configured Admin API Key (test value, 40 characters).</summary>
    public const string Key = "test-admin-key-0123456789abcdefghijklmno";

    /// <summary>The settings of an admin test app, plus <paramref name="extra"/>.</summary>
    /// <param name="extra">More settings, or null.</param>
    /// <returns>The settings.</returns>
    public static Dictionary<string, string?> Settings(IReadOnlyDictionary<string, string?>? extra = null)
    {
        var settings = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase)
        {
            ["ToyArt:Auth:Admins:0"] = AdminUsername,
            ["ToyArt:Admin:ApiKeys:0:Name"] = KeyName,
            ["ToyArt:Admin:ApiKeys:0:Key"] = Key,
        };
        foreach (var (key, value) in extra ?? new Dictionary<string, string?>())
        {
            settings[key] = value;
        }

        return settings;
    }

    /// <summary>Starts an admin test app.</summary>
    /// <param name="extra">More settings, or null.</param>
    /// <returns>The app.</returns>
    public static Task<EngineApp> StartAsync(IReadOnlyDictionary<string, string?>? extra = null) => EngineApp.StartAsync(settings: Settings(extra));

    /// <summary>Registers an Account and returns its access token and id.</summary>
    /// <param name="app">The app.</param>
    /// <param name="username">The username (default a fresh one).</param>
    /// <returns>The token and Account id.</returns>
    public static async Task<(string Token, string AccountId)> RegisterAsync(EngineApp app, string? username = null)
    {
        using var http = app.CreateClient();
        var body = new Dictionary<string, string?> { ["username"] = username ?? AuthApi.NewUsername(), ["password"] = AuthApi.GoodPassword };
        using var response = await http.PostAsJsonAsync(new Uri("/api/auth/register", UriKind.Relative), body, TestContext.Current.CancellationToken);
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        return (json.RootElement.GetProperty("accessToken").GetString()!, json.RootElement.GetProperty("account").GetProperty("id").GetString()!);
    }

    /// <summary>A client with a bearer token.</summary>
    /// <param name="app">The app.</param>
    /// <param name="token">The access token.</param>
    /// <returns>The client.</returns>
    public static HttpClient Bearer(EngineApp app, string token)
    {
        var client = app.CreateClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return client;
    }

    /// <summary>A client that sends <c>X-ToyArt-Admin-Key</c>.</summary>
    /// <param name="app">The app.</param>
    /// <param name="key">The key to send (default the configured one).</param>
    /// <returns>The client.</returns>
    public static HttpClient WithKey(EngineApp app, string key = Key)
    {
        var client = app.CreateClient();
        client.DefaultRequestHeaders.Add("X-ToyArt-Admin-Key", key);
        return client;
    }

    /// <summary>GETs a path.</summary>
    public static Task<HttpResponseMessage> GetAsync(HttpClient client, string path) =>
        client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);

    /// <summary>POSTs a JSON body.</summary>
    public static Task<HttpResponseMessage> PostAsync(HttpClient client, string path, object? body = null) =>
        client.PostAsJsonAsync(new Uri(path, UriKind.Relative), body ?? new Dictionary<string, object?>(), TestContext.Current.CancellationToken);

    /// <summary>The JSON body of a response.</summary>
    public static async Task<JsonElement> JsonAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        return json.RootElement.Clone();
    }

    /// <summary>The <c>code</c> of a problem answer.</summary>
    public static async Task<string?> CodeAsync(HttpResponseMessage response) =>
        (await JsonAsync(response)).GetProperty("code").GetString();
}
