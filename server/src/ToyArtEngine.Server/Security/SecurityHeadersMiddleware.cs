using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;

namespace ToyArtEngine.Server.Security;

/// <summary>
/// Adds the security headers of §6.1 (SEC-09) to <b>every</b> response: API, health, client files,
/// the dev proxy and errors. The headers are set in <c>Response.OnStarting</c>, so they land on top of
/// whatever a later middleware or the proxied Vite answer wrote. The Content-Security-Policy goes on
/// <c>text/html</c> answers only.
/// </summary>
internal sealed class SecurityHeadersMiddleware
{
    private readonly RequestDelegate _next;
    private readonly string _contentSecurityPolicy;

    /// <summary>Creates the middleware.</summary>
    /// <param name="next">The rest of the pipeline.</param>
    /// <param name="options">The engine options (<c>Security:ContentSecurityPolicy</c>).</param>
    /// <param name="environment">Development widens the default CSP for Vite's HMR socket.</param>
    public SecurityHeadersMiddleware(RequestDelegate next, IOptions<ToyArtOptions> options, IHostEnvironment environment)
    {
        ArgumentNullException.ThrowIfNull(options);
        ArgumentNullException.ThrowIfNull(environment);
        _next = next;
        _contentSecurityPolicy = ContentSecurityPolicyFor(options.Value.Security, environment.IsDevelopment());
    }

    /// <summary>
    /// The CSP of served HTML: the configured policy, else <see cref="ToyArtSecurityDefaults.ContentSecurityPolicy"/>;
    /// in Development the default also allows <c>ws: wss:</c> in <c>connect-src</c> (Vite's HMR socket).
    /// </summary>
    /// <param name="security">The security options.</param>
    /// <param name="development">Whether the host runs in Development.</param>
    /// <returns>The header value.</returns>
    public static string ContentSecurityPolicyFor(SecurityOptions security, bool development)
    {
        ArgumentNullException.ThrowIfNull(security);
        if (security.ContentSecurityPolicy is { } configured)
        {
            return configured;
        }

        return development
            ? ToyArtSecurityDefaults.ContentSecurityPolicy.Replace(
                "connect-src 'self' data: blob:;",
                "connect-src 'self' data: blob: ws: wss:;",
                StringComparison.Ordinal)
            : ToyArtSecurityDefaults.ContentSecurityPolicy;
    }

    /// <summary>Registers the headers for this response, then runs the rest of the pipeline.</summary>
    /// <param name="context">The request context.</param>
    /// <returns>The rest of the pipeline.</returns>
    public Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.OnStarting(ApplyHeaders, context);
        return _next(context);
    }

    private Task ApplyHeaders(object state)
    {
        var response = ((HttpContext)state).Response;
        var headers = response.Headers;
        headers.XContentTypeOptions = "nosniff";
        headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
        headers.XFrameOptions = "SAMEORIGIN";
        headers["Cross-Origin-Opener-Policy"] = "same-origin";
        if (response.ContentType is { } contentType && contentType.StartsWith("text/html", StringComparison.OrdinalIgnoreCase))
        {
            headers.ContentSecurityPolicy = _contentSecurityPolicy;
        }
        else
        {
            // A proxied non-HTML answer must not carry a policy the engine did not choose.
            headers.Remove("Content-Security-Policy");
        }

        return Task.CompletedTask;
    }
}
