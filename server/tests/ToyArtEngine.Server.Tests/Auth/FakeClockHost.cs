using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Tests.TestServer;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>A <see cref="TimeProvider"/> the test moves by hand.</summary>
internal sealed class FakeClock : TimeProvider
{
    private DateTimeOffset _now = DateTimeOffset.UtcNow;

    /// <inheritdoc/>
    public override DateTimeOffset GetUtcNow() => _now;

    /// <summary>Moves the clock forward.</summary>
    public void Advance(TimeSpan by) => _now += by;
}

/// <summary>The test host with a <see cref="FakeClock"/> as the server's <see cref="TimeProvider"/>.</summary>
public class FakeClockHost : ToyArtTestHost
{
    /// <summary>The server's clock.</summary>
    internal FakeClock Clock { get; } = new();

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services => services.AddSingleton<TimeProvider>(Clock));
    }
}
