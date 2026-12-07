using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The optional HTTP to HTTPS redirect (M17 contract §6): on with <c>ToyArt:Hosting:HttpsRedirect</c>
/// outside Development, and never for the probes <c>/healthz</c> and <c>/readyz</c>, which speak HTTP,
/// nor for connections to the admin port (<c>ToyArt:Admin:Port</c>), a plain-HTTP loopback listener
/// that the redirect would send to the public HTTPS port, where admin routes do not exist.
/// </summary>
internal static class HttpsRedirectSetup
{
    /// <summary>Adds <c>UseHttpsRedirection</c> for every path but the probes and every connection but the admin port's, when the option is on.</summary>
    /// <param name="app">The Game server; call right after the forwarded headers.</param>
    /// <param name="hosting">The Hosting options.</param>
    /// <param name="adminPort"><c>ToyArt:Admin:Port</c>, or null when admin routes answer on every port.</param>
    public static void Use(WebApplication app, HostingOptions hosting, int? adminPort)
    {
        if (!hosting.HttpsRedirect || app.Environment.IsDevelopment())
        {
            return;
        }

        app.UseWhen(context => Redirects(context, adminPort), branch => branch.UseHttpsRedirection());
    }

    /// <summary>True when a request goes through the redirect: not a probe, and not on the admin port.</summary>
    /// <param name="context">The request.</param>
    /// <param name="adminPort"><c>ToyArt:Admin:Port</c>, or null.</param>
    /// <returns>Whether <c>UseHttpsRedirection</c> sees the request.</returns>
    public static bool Redirects(HttpContext context, int? adminPort)
    {
        ArgumentNullException.ThrowIfNull(context);
        return !IsProbe(context.Request.Path) && (adminPort is not { } port || context.Connection.LocalPort != port);
    }

    /// <summary>True for <c>/healthz</c> and <c>/readyz</c> (any case, trailing slash allowed).</summary>
    /// <param name="path">The request path.</param>
    /// <returns>Whether the path is a health probe.</returns>
    public static bool IsProbe(PathString path)
    {
        var value = (path.Value ?? "").TrimEnd('/');
        return string.Equals(value, "/healthz", StringComparison.OrdinalIgnoreCase)
            || string.Equals(value, "/readyz", StringComparison.OrdinalIgnoreCase);
    }
}
