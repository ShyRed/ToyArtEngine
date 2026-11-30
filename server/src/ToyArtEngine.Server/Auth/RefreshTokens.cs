using System.Buffers.Text;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Refresh tokens (§9.4, ADR 0057): 32 random bytes as base64url, carried only in the
/// <c>toyart_refresh</c> cookie (<c>HttpOnly; SameSite=Strict; Path=/api/auth</c>, <c>Secure</c> on
/// HTTPS and always outside Development) and stored only as the SHA-256 hex of the token (S3).
/// </summary>
internal sealed class RefreshTokens(IOptions<ToyArtOptions> options, IHostEnvironment environment)
{
    /// <summary>The cookie name.</summary>
    public const string CookieName = "toyart_refresh";

    /// <summary>The cookie path: only the auth routes ever receive it.</summary>
    public const string CookiePath = "/api/auth";

    /// <summary>The CSRF header refresh and logout require.</summary>
    public const string CsrfHeader = "X-ToyArt-Csrf";

    /// <summary>Random bytes per token.</summary>
    public const int TokenBytes = 32;

    /// <summary>A new random token (the cookie value).</summary>
    /// <returns>The token text.</returns>
    public static string NewToken() => Base64Url.EncodeToString(RandomNumberGenerator.GetBytes(TokenBytes));

    /// <summary>The stored form of a token: lower-case hex of the SHA-256 of its text.</summary>
    /// <param name="token">The token text.</param>
    /// <returns>The hash.</returns>
    public static string Hash(string token) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    /// <summary>True when the request carries <c>X-ToyArt-Csrf: 1</c>.</summary>
    /// <param name="request">The request.</param>
    /// <returns>Whether the CSRF header is present.</returns>
    public static bool HasCsrfHeader(HttpRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        return request.Headers.TryGetValue(CsrfHeader, out var value) && value.Count == 1 && value[0] == "1";
    }

    /// <summary>The token of the request's cookie, or null.</summary>
    /// <param name="request">The request.</param>
    /// <returns>The token text.</returns>
    public static string? Read(HttpRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        return request.Cookies.TryGetValue(CookieName, out var token) && !string.IsNullOrEmpty(token) ? token : null;
    }

    /// <summary>Sets the cookie to <paramref name="token"/> for the refresh lifetime.</summary>
    /// <param name="context">The current request.</param>
    /// <param name="token">The token text.</param>
    public void Write(HttpContext context, string token)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.Cookies.Append(CookieName, token, CookieOptions(context, options.Value.Auth.RefreshTokenLifetime));
    }

    /// <summary>Clears the cookie.</summary>
    /// <param name="context">The current request.</param>
    public void Clear(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.Cookies.Delete(CookieName, CookieOptions(context, null));
    }

    private CookieOptions CookieOptions(HttpContext context, TimeSpan? maxAge) => new()
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Strict,
        Path = CookiePath,
        Secure = context.Request.IsHttps || !environment.IsDevelopment(),
        MaxAge = maxAge,
        IsEssential = true,
    };
}
