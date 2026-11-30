using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Tests.Projects;
using Xunit;
using static ToyArtEngine.Server.Tests.Assets.TestFiles;
using static ToyArtEngine.Server.Tests.Projects.ContentHttp;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// §11.2 and §10 when the server's own request body limit trips before the endpoint's counter (Kestrel
/// throws <see cref="BadHttpRequestException"/> 413 from the body read; it counts chunk framing and
/// what its pump read ahead): an upload is still 413 TAE8801 and a document still 422 TAE8806, never
/// 500 TAE8504. The host simulates Kestrel's throw for requests that carry <see cref="ServerLimitHost.TripHeader"/>.
/// </summary>
public sealed class ServerBodyLimitTests(ServerLimitHost host) : IClassFixture<ServerLimitHost>
{
    [Fact]
    public async Task AnUploadOverTheServersBodyLimitIs413()
    {
        using var session = await host.SignedInClientAsync();
        session.Client.DefaultRequestHeaders.Add(ServerLimitHost.TripHeader, "1");
        using var response = await UploadAsync(session.Client, NewFileName("png"), Png(4, 4));
        await AssertProblemAsync(response, 413, "TAE8801");
        Assert.Empty(Directory.EnumerateFiles(Path.Combine(host.DataRoot, "tmp")));
    }

    [Fact]
    public async Task ADocumentOverTheServersBodyLimitIs422()
    {
        using var session = await host.SignedInClientAsync();
        session.Client.DefaultRequestHeaders.Add(ServerLimitHost.TripHeader, "1");
        var id = NewId("level");
        using var response = await PutDocumentAsync(session.Client, id, LevelBody(id, 1), create: true);
        await AssertProblemAsync(response, 422, "TAE8806");
    }
}

/// <summary>A <see cref="ContentTestHost"/> whose request bodies throw Kestrel's "too large" exception on request.</summary>
public sealed class ServerLimitHost : ContentTestHost
{
    /// <summary>The header that makes the body throw <see cref="BadHttpRequestException"/> 413 on its first read.</summary>
    public const string TripHeader = "X-Test-Trip-Body-Limit";

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services => services.AddSingleton<IStartupFilter, TripFilter>());
    }

    private sealed class TripFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            app.Use((context, nextMiddleware) =>
            {
                if (context.Request.Headers.ContainsKey(TripHeader))
                {
                    context.Request.Body = new TrippingStream();
                }

                return nextMiddleware(context);
            });
            next(app);
        };
    }

    /// <summary>A body that throws what Kestrel throws once a body exceeds its limit.</summary>
    private sealed class TrippingStream : Stream
    {
        public override bool CanRead => true;

        public override bool CanSeek => false;

        public override bool CanWrite => false;

        public override long Length => throw new NotSupportedException();

        public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

        public override int Read(byte[] buffer, int offset, int count) => throw TooLarge();

        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
            ValueTask.FromException<int>(TooLarge());

        public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
            Task.FromException<int>(TooLarge());

        public override void Flush()
        {
        }

        public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

        public override void SetLength(long value) => throw new NotSupportedException();

        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        private static BadHttpRequestException TooLarge() => new("Request body too large.", StatusCodes.Status413PayloadTooLarge);
    }
}
