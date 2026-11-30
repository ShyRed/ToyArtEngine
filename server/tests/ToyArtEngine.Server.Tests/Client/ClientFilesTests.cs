using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using ToyArtEngine.Server.Client;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.Hosting;
using Xunit;

namespace ToyArtEngine.Server.Tests.Client;

/// <summary>SRV-02, AST-15: client files, caching, SPA fallback, unknown /api routes and path safety.</summary>
public sealed class ClientFilesTests
{
    /// <summary>The <c>index.html</c> of the test client.</summary>
    public const string IndexHtml = "<!doctype html><html><head><title>test client</title></head><body></body></html>";

    /// <summary>Starts a Testing server whose <c>ToyArt:Client:Directory</c> holds a small built client.</summary>
    /// <param name="environment">The host environment.</param>
    /// <param name="settings">Extra settings.</param>
    /// <returns>The started app.</returns>
    internal static async Task<EngineApp> StartWithClientDirectoryAsync(
        string environment = "Testing", IReadOnlyDictionary<string, string?>? settings = null)
    {
        // A relative folder: resolved against the content root (the app's temp folder).
        var all = new Dictionary<string, string?>(settings ?? new Dictionary<string, string?>()) { ["ToyArt:Client:Directory"] = "client" };
        return await EngineApp.StartAsync(environment, all, prepare: WriteClient);
    }

    private static void WriteClient(string tempRoot)
    {
        var client = Path.Combine(tempRoot, "client");
        Directory.CreateDirectory(Path.Combine(client, "assets"));
        Directory.CreateDirectory(Path.Combine(client, "content", "levels"));
        File.WriteAllText(Path.Combine(client, "index.html"), IndexHtml);
        File.WriteAllText(Path.Combine(client, "assets", "app-1234.js"), "console.log('toy');");
        File.WriteAllText(Path.Combine(client, "content", "levels", "start.level.json"), "{}");
        File.WriteAllText(Path.Combine(client, "notes.xyz"), "unknown type");
        File.WriteAllText(Path.Combine(tempRoot, "outside-secret.txt"), "secret");
    }

    [Fact]
    public void TheEmbeddedProviderServesManifestResourcesUnderAPrefix()
    {
        var provider = ClientFileProviders.Embedded(typeof(MigrationRunner).Assembly, MigrationRunner.ResourcePrefix);

        var file = provider.GetFileInfo("/0001_init.sql");

        Assert.True(file.Exists);
        Assert.Equal("0001_init.sql", file.Name);
        Assert.True(file.Length > 0);
        using var reader = new StreamReader(file.CreateReadStream());
        Assert.Contains("CREATE TABLE accounts", reader.ReadToEnd(), StringComparison.Ordinal);
        Assert.False(provider.GetFileInfo("missing.sql").Exists);
    }

    [Fact]
    public async Task UseEmbeddedClientServesTheEmbeddedFiles()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine =>
            engine.UseEmbeddedClient(typeof(MigrationRunner).Assembly, MigrationRunner.ResourcePrefix));
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/0001_init.sql", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("application/octet-stream", response.Content.Headers.ContentType?.MediaType);
        Assert.Equal("attachment", response.Content.Headers.ContentDisposition?.DispositionType);
    }

    [Fact]
    public async Task HashedAssetsAreImmutable()
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/assets/app-1234.js", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("public, max-age=31536000, immutable", response.Headers.CacheControl?.ToString());
        Assert.Equal("text/javascript", response.Content.Headers.ContentType?.MediaType);
        Assert.Matches("^\"[0-9a-f]{32}\"$", response.Headers.ETag?.ToString());
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/index.html")]
    [InlineData("/content/levels/start.level.json")]
    public async Task OtherFilesRevalidateAndAnswer304OnAMatchingETag(string path)
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var first = await client.GetAsync(new Uri(path, UriKind.Relative), cancellationToken);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("no-cache", first.Headers.CacheControl?.ToString());
        var etag = first.Headers.ETag!;

        using var again = new HttpRequestMessage(HttpMethod.Get, new Uri(path, UriKind.Relative));
        again.Headers.IfNoneMatch.Add(etag);
        using var second = await client.SendAsync(again, cancellationToken);

        Assert.Equal(HttpStatusCode.NotModified, second.StatusCode);
        Assert.Equal(etag, second.Headers.ETag);
        Assert.Empty(await second.Content.ReadAsByteArrayAsync(cancellationToken));
    }

    [Fact]
    public async Task SpaRoutesWithAnHtmlAcceptGetIndexHtml()
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var page = new HttpRequestMessage(HttpMethod.Get, new Uri("/play/level-1", UriKind.Relative));
        page.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var spa = await client.SendAsync(page, cancellationToken);
        using var noAccept = await client.GetAsync(new Uri("/play/level-1", UriKind.Relative), cancellationToken);
        using var missingFile = new HttpRequestMessage(HttpMethod.Get, new Uri("/missing.js", UriKind.Relative));
        missingFile.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var missing = await client.SendAsync(missingFile, cancellationToken);

        Assert.Equal(HttpStatusCode.OK, spa.StatusCode);
        Assert.Equal(IndexHtml, await spa.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal("no-cache", spa.Headers.CacheControl?.ToString());
        Assert.Equal(HttpStatusCode.NotFound, noAccept.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);
        Assert.Empty(await missing.Content.ReadAsByteArrayAsync(cancellationToken));
    }

    [Fact]
    public async Task UnknownApiRoutesAreTae8505NeverTheSpaPage()
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri("/api/does-not-exist", UriKind.Relative));
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/html"));
        using var response = await client.SendAsync(request, cancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(cancellationToken));
        Assert.Equal("TAE8505", json.RootElement.GetProperty("code").GetString());
        Assert.Equal(404, json.RootElement.GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task UnknownExtensionsDownloadAndHeadHasNoBody()
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();
        var cancellationToken = TestContext.Current.CancellationToken;

        using var unknown = await client.GetAsync(new Uri("/notes.xyz", UriKind.Relative), cancellationToken);
        using var head = await client.SendAsync(new HttpRequestMessage(HttpMethod.Head, new Uri("/index.html", UriKind.Relative)), cancellationToken);

        Assert.Equal("application/octet-stream", unknown.Content.Headers.ContentType?.MediaType);
        Assert.Equal("attachment", unknown.Content.Headers.ContentDisposition?.DispositionType);
        Assert.Equal(HttpStatusCode.OK, head.StatusCode);
        Assert.Equal("text/html", head.Content.Headers.ContentType?.MediaType);
        Assert.Empty(await head.Content.ReadAsByteArrayAsync(cancellationToken));
    }

    [Theory]
    [InlineData("/..%5Coutside-secret.txt")]
    [InlineData("/assets%5C..%5C..%5Coutside-secret.txt")]
    [InlineData("/%2E%2E/outside-secret.txt")]
    public async Task PathTraversalIsRejected(string path)
    {
        await using var app = await StartWithClientDirectoryAsync();
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri(path, UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/", "index.html")]
    [InlineData("/assets/app.js", "assets/app.js")]
    [InlineData("/a/../b", null)]
    [InlineData("/a/./b", null)]
    [InlineData("/a//b", null)]
    [InlineData("/a\\b", null)]
    [InlineData("/c:/windows", null)]
    [InlineData("/assets/", null)]
    public void PathsAreNormalizedBeforeLookup(string requestPath, string? expected)
    {
        Assert.Equal(expected, ClientFilesMiddleware.NormalizePath(requestPath));
    }

    [Theory]
    [InlineData("index.html", "text/html; charset=utf-8", false)]
    [InlineData("a.wasm", "application/wasm", false)]
    [InlineData("a.ktx2", "image/ktx2", false)]
    [InlineData("a.glb", "model/gltf-binary", false)]
    [InlineData("a.woff2", "font/woff2", false)]
    [InlineData("a.svg", "application/octet-stream", true)]
    [InlineData("a.exe", "application/octet-stream", true)]
    public void ContentTypesComeFromTheFixedTable(string fileName, string contentType, bool attachment)
    {
        Assert.Equal((contentType, attachment), ClientFilesMiddleware.ContentTypeOf(fileName));
    }
}
