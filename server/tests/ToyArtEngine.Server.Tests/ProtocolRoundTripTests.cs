using MessagePack;
using ToyArtEngine.Protocol;
using Xunit;

namespace ToyArtEngine.Server.Tests;

/// <summary>Smoke test: generated protocol types serialize with MessagePack-CSharp in the agreed wire layout.</summary>
public sealed class ProtocolRoundTripTests
{
    [Fact]
    public void PingEncodesAsFieldArrayAndRoundTrips()
    {
        var ping = new Ping { ClientTimeMs = 1234 };

        var bytes = MessagePackSerializer.Serialize(ping, cancellationToken: TestContext.Current.CancellationToken);

        // Fields are a MessagePack array in schema order: [clientTimeMs, rttMs] -> fixarray(2), uint16 1234, 0.
        Assert.Equal(new byte[] { 0x92, 0xCD, 0x04, 0xD2, 0x00 }, bytes);
        var decoded = MessagePackSerializer.Deserialize<Ping>(bytes, cancellationToken: TestContext.Current.CancellationToken);
        Assert.Equal(1234, decoded.ClientTimeMs);
    }
}
