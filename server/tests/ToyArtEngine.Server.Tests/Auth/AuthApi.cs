using System.Buffers.Text;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>Small HTTP helpers for the auth and Account tests.</summary>
internal static class AuthApi
{
    /// <summary>A password that passes the default policy.</summary>
    public const string GoodPassword = "correct horse battery";

    /// <summary>A fresh username that matches the username rule.</summary>
    public static string NewUsername() => "u" + Guid.NewGuid().ToString("N")[..12];

    /// <summary>POSTs a JSON body.</summary>
    public static Task<HttpResponseMessage> PostAsync(HttpClient client, string path, object? body = null) =>
        client.PostAsJsonAsync(new Uri(path, UriKind.Relative), body ?? new Dictionary<string, object?>(), TestContext.Current.CancellationToken);

    /// <summary>PUTs a JSON body.</summary>
    public static Task<HttpResponseMessage> PutAsync(HttpClient client, string path, object body) =>
        client.PutAsJsonAsync(new Uri(path, UriKind.Relative), body, TestContext.Current.CancellationToken);

    /// <summary>GETs a path.</summary>
    public static Task<HttpResponseMessage> GetAsync(HttpClient client, string path) =>
        client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);

    /// <summary>POSTs to refresh or logout with the CSRF header and, optionally, an explicit cookie.</summary>
    public static async Task<HttpResponseMessage> CookieCallAsync(HttpClient client, string path, string? cookie = null, bool csrf = true)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(path, UriKind.Relative));
        if (csrf)
        {
            request.Headers.Add("X-ToyArt-Csrf", "1");
        }

        if (cookie is not null)
        {
            request.Headers.Add("Cookie", "toyart_refresh=" + cookie);
        }

        return await client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    /// <summary>A client that keeps no cookies (cookies are sent by hand).</summary>
    public static HttpClient RawClient(ToyArtTestHost host) =>
        host.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), HandleCookies = false });

    /// <summary>A raw client with a bearer token.</summary>
    public static HttpClient RawClient(ToyArtTestHost host, string accessToken)
    {
        var client = RawClient(host);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return client;
    }

    /// <summary>The full <c>toyart_refresh</c> Set-Cookie header of a response, or null.</summary>
    public static string? RefreshSetCookie(HttpResponseMessage response) =>
        response.Headers.TryGetValues("Set-Cookie", out var values)
            ? values.FirstOrDefault(value => value.StartsWith("toyart_refresh=", StringComparison.Ordinal))
            : null;

    /// <summary>The <c>toyart_refresh</c> cookie value a response sets, or null (empty when it clears the cookie).</summary>
    public static string? RefreshCookie(HttpResponseMessage response)
    {
        var header = RefreshSetCookie(response);
        if (header is null)
        {
            return null;
        }

        var start = "toyart_refresh=".Length;
        var end = header.IndexOf(';', start);
        return end < 0 ? header[start..] : header[start..end];
    }

    /// <summary>The <c>code</c> of a problem answer.</summary>
    public static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        return json.RootElement.GetProperty("code").GetString();
    }

    /// <summary>The JSON body of an answer.</summary>
    public static async Task<JsonElement> JsonAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        return json.RootElement.Clone();
    }

    /// <summary>The decoded payload of a <c>tae1</c> access token.</summary>
    public static JsonElement TokenPayload(string accessToken)
    {
        using var json = JsonDocument.Parse(Base64Url.DecodeFromChars(accessToken.Split('.')[1]));
        return json.RootElement.Clone();
    }

    /// <summary>The string items of a JSON array.</summary>
    public static string[] Strings(JsonElement array) => [.. array.EnumerateArray().Select(item => item.GetString()!)];
}
