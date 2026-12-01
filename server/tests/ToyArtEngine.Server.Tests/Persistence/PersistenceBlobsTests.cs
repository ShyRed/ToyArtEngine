using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Persistence;
using Xunit;

namespace ToyArtEngine.Server.Tests.Persistence;

/// <summary>M10 contract §10.2: the BLOB columns are MessagePack arrays of pairs, written by hand.</summary>
public sealed class PersistenceBlobsTests
{
    [Fact]
    public void NamedBlobsRoundTripInNameOrder()
    {
        var bytes = PersistenceBlobs.EncodeNamed(new Dictionary<string, byte[]> { ["windUp"] = [1, 2], ["color"] = [] });

        Assert.Equal(Convert.FromHexString("9292A5636F6C6F72C40092A677696E645570C4020102"), bytes);
        var decoded = PersistenceBlobs.DecodeNamed(bytes);
        Assert.Equal(new byte[] { 1, 2 }, decoded["windUp"]);
        Assert.Empty(decoded["color"]);
    }

    [Fact]
    public void AnInventoryKeepsEverySlotInOrder()
    {
        InventorySlotState[] slots = [new("marble", 3), InventorySlotState.Empty, new("key", 1)];

        var bytes = PersistenceBlobs.EncodeInventory(slots);

        Assert.Equal(slots, PersistenceBlobs.DecodeInventory(bytes));
        Assert.Equal(Convert.FromHexString("9292A66D6172626C650392A000"), PersistenceBlobs.EncodeInventory([new("marble", 3), InventorySlotState.Empty]));
    }

    [Theory]
    [InlineData("91A1")] // An entry that is not an array.
    [InlineData("9191A161")] // A pair with one element.
    [InlineData("90C0")] // Bytes after the array.
    [InlineData("C0")] // Not an array.
    [InlineData("92")] // Truncated.
    public void MalformedBlobsFailWithTae8938(string hex)
    {
        var error = Assert.Throws<ToyArtException>(() => PersistenceBlobs.DecodeNamed(Convert.FromHexString(hex)));

        Assert.Equal("TAE8938", error.Code);
    }

    [Fact]
    public void ANegativeItemCountFailsWithTae8938() =>
        Assert.Equal("TAE8938", Assert.Throws<ToyArtException>(() => PersistenceBlobs.DecodeInventory(Convert.FromHexString("9192A178FF"))).Code);
}
