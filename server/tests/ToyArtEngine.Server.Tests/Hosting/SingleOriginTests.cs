using System.Net;
using ToyArtEngine.Server.Tests.Client;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>S7: client files, the API and health come from one origin; the server never sets CORS headers.</summary>
public sealed class SingleOriginTests
{
    [Fact]
    public async Task ClientApiAndHealthShareOneOriginWithoutCors()
    {
        await using var app = await ClientFilesTests.StartWithClientDirectoryAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        foreach (var (method, path) in new[]
        {
            (HttpMethod.Get, "/"),
            (HttpMethod.Get, "/assets/app-1234.js"),
            (HttpMethod.Get, "/healthz"),
            (HttpMethod.Get, "/readyz"),
            (HttpMethod.Get, "/api/nothing-here"),
            (HttpMethod.Post, "/api/auth/guest"),
            (HttpMethod.Options, "/api/account"),
            (HttpMethod.Options, "/"),
        })
        {
            using var request = new HttpRequestMessage(method, new Uri(path, UriKind.Relative));
            request.Headers.Add("Origin", "https://elsewhere.example");
            request.Headers.Add("Access-Control-Request-Method", "PUT");
            using var response = await client.SendAsync(request, cancellationToken);

            Assert.NotEqual(HttpStatusCode.InternalServerError, response.StatusCode);
            Assert.DoesNotContain(response.Headers, header => header.Key.StartsWith("Access-Control-", StringComparison.OrdinalIgnoreCase));
        }

        var page = await client.GetStringAsync(new Uri("/", UriKind.Relative), cancellationToken);
        Assert.Contains("<html", page, StringComparison.Ordinal);
    }
}
