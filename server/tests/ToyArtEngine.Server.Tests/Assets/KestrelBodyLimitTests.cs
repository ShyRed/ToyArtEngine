using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// §11.2 and §10 on real Kestrel (the in-memory test server applies no request body limit): a chunked
/// upload one byte over the limit is 413 TAE8801 and a chunked document one byte over 8 MiB is 422
/// TAE8806 (the endpoint's own counter trips before Kestrel's request body limit), never 500; a
/// chunked upload of exactly the limit is received in full.
/// </summary>
public sealed class KestrelBodyLimitTests(KestrelContentTestHost host) : IClassFixture<KestrelContentTestHost>
{
    [Fact]
    public async Task AChunkedUploadOverTheLimitIs413()
    {
        using var session = await host.SignedInKestrelClientAsync();
        var chunked = new StreamContent(new ZeroStream(KestrelContentTestHost.UploadLimit + 1));
        Assert.Null(chunked.Headers.ContentLength);
        using var response = await UploadAsync(session.Client, NewFileName("png"), chunked);
        await AssertProblemAsync(response, 413, "TAE8801");
    }

    [Fact]
    public async Task AChunkedUploadAtTheLimitIsReceived()
    {
        using var session = await host.SignedInKestrelClientAsync();
        using var response = await UploadAsync(session.Client, NewFileName("png"), new StreamContent(new ZeroStream(KestrelContentTestHost.UploadLimit)));
        await AssertProblemAsync(response, 415, "TAE8802"); // Received in full, then sniffed: zeros are no PNG.
    }

    [Fact]
    public async Task AChunkedDocumentOverTheLimitIs422()
    {
        using var session = await host.SignedInKestrelClientAsync();
        var id = NewId("level");
        using var request = new HttpRequestMessage(HttpMethod.Put, DocumentsRoute + "/" + id)
        {
            Content = new StreamContent(new ZeroStream((8L * 1024 * 1024) + 1)),
        };
        request.Headers.IfNoneMatch.Add(System.Net.Http.Headers.EntityTagHeaderValue.Any);
        using var response = await session.Client.SendAsync(request, TestContext.Current.CancellationToken);
        await AssertProblemAsync(response, 422, "TAE8806");
    }
}

/// <summary>A <see cref="ContentTestHost"/> on real Kestrel (a loopback port), with a 100,000-byte upload limit.</summary>
public sealed class KestrelContentTestHost : ContentTestHost
{
    /// <summary>The upload limit of this host.</summary>
    public const long UploadLimit = 100_000;

    /// <summary>Kestrel on a free loopback port.</summary>
    public KestrelContentTestHost()
        : base(new Dictionary<string, string?> { ["ToyArt:Uploads:MaxBytes"] = UploadLimit.ToString(System.Globalization.CultureInfo.InvariantCulture) })
    {
        UseKestrel(0);
    }

    /// <summary>A signed-in client that talks to Kestrel over the loopback port.</summary>
    /// <returns>The client and the Account id; the caller disposes it.</returns>
    public async Task<ContentSession> SignedInKestrelClientAsync()
    {
        StartServer();
        using var session = await SignedInClientAsync();
        var address = Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
        var client = new HttpClient { BaseAddress = new Uri(address) };
        client.DefaultRequestHeaders.Add(AccountHeader, session.AccountId);
        return new ContentSession(client, session.AccountId);
    }
}
