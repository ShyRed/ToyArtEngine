using System.Collections.Concurrent;
using ToyArtEngine.Server.Persistence;
using ToyArtEngine.Server.Tests.Authority;

namespace ToyArtEngine.Server.Tests.OpenWorld.Hosting;

/// <summary>
/// A persistence writer for eviction tests: like <see cref="MemoryWriter"/>, but it can fail every
/// batch (<see cref="Failing"/>, nothing is stored) or hold batches until <see cref="ReleaseHeld"/>
/// (a slow writer).
/// </summary>
/// <param name="worlds">The store the batches go to (read on the first write: the kit creates it after the services).</param>
internal sealed class ControlledWriter(Func<FakeWorlds> worlds) : IPersistenceWriter
{
    private MemoryWriter? _store;
    private readonly ConcurrentQueue<PersistenceBatch> _held = new();

    /// <summary>When true, every batch is reported failed and nothing is stored.</summary>
    public bool Failing { get; set; }

    /// <summary>When true, batches wait in <see cref="Held"/> until <see cref="ReleaseHeld"/>.</summary>
    public bool Holding { get; set; }

    /// <summary>The batches waiting.</summary>
    public int Held => _held.Count;

    /// <summary>Batches reported failed.</summary>
    public int FailedBatches { get; private set; }

    /// <inheritdoc/>
    public bool TryEnqueue(PersistenceBatch batch)
    {
        ArgumentNullException.ThrowIfNull(batch);
        if (Holding)
        {
            _held.Enqueue(batch);
            return true;
        }

        Write(batch);
        return true;
    }

    /// <summary>Writes (or fails) every held batch in order.</summary>
    public void ReleaseHeld()
    {
        Holding = false;
        while (_held.TryDequeue(out var batch))
        {
            Write(batch);
        }
    }

    private void Write(PersistenceBatch batch)
    {
        if (Failing)
        {
            FailedBatches++;
            batch.Committed?.Invoke(batch.Id, false);
            return;
        }

        (_store ??= new MemoryWriter(worlds())).TryEnqueue(batch);
    }
}
