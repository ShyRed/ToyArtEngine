using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// The optional HTTP to HTTPS redirect (M17 contract §6): on with <c>ToyArt:Hosting:HttpsRedirect</c>
/// outside Development, and never for the probes <c>/healthz</c> and <c>/readyz</c>, which speak HTTP.
/// </summary>
internal static class HttpsRedirectSetup
{
    /// <summary>Adds <c>UseHttpsRedirection</c> for every path but the probes, when the option is on.</summary>
    /// <param name="app">The Game server; call right after the forwarded headers.</param>
    /// <param name="hosting">The Hosting options.</param>
    public static void Use(WebApplication app, HostingOptions hosting)
    {
        if (!hosting.HttpsRedirect || app.Environment.IsDevelopment())
        {
            return;
        }

        app.UseWhen(context => !IsProbe(context.Request.Path), branch => branch.UseHttpsRedirection());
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
