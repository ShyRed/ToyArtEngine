using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// The hash lock of <see cref="BlobStore"/>: an upload's commit and row insert and a delete's reference
/// check and blob delete never interleave for one hash, so a delete cannot remove a blob a new row is
/// about to point to.
/// </summary>
public sealed class BlobStoreLockTests : IDisposable
{
    private static readonly string Hash = "ab" + new string('0', 60) + "cd";

    private readonly TempDatabase _database = new();

    [Fact]
    public async Task ASecondHolderOfOneHashWaitsForTheFirst()
    {
        var blobs = new BlobStore(_database.Database);
        var first = await blobs.LockAsync(Hash, TestContext.Current.CancellationToken);
        var second = blobs.LockAsync(Hash, TestContext.Current.CancellationToken);
        await Task.Delay(50, TestContext.Current.CancellationToken);
        Assert.False(second.IsCompleted);

        first.Dispose();
        first.Dispose(); // A second dispose releases nothing more.
        using var held = await second.WaitAsync(TimeSpan.FromSeconds(5), TestContext.Current.CancellationToken);
        var third = blobs.LockAsync(Hash, TestContext.Current.CancellationToken);
        await Task.Delay(50, TestContext.Current.CancellationToken);
        Assert.False(third.IsCompleted);
        held.Dispose();
        (await third).Dispose();
    }

    [Fact]
    public async Task ANonHashIsRejected()
    {
        var blobs = new BlobStore(_database.Database);
        await Assert.ThrowsAsync<ArgumentException>(() => blobs.LockAsync("../escape", TestContext.Current.CancellationToken));
    }

    /// <inheritdoc/>
    public void Dispose() => _database.Dispose();
}
