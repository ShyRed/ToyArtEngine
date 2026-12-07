using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Storage;

/// <summary>
/// Writes one <see cref="PersistenceBatch"/> in one transaction (M10 contract §10.6) through the
/// persistence repositories (removals before
/// upserts). A failure rolls the whole batch back and throws.
/// </summary>
/// <param name="database">The Game's database.</param>
internal sealed class PersistenceCommitter(SqliteDatabase database) : IPersistenceCommitter
{
    /// <inheritdoc/>
    public async Task CommitAsync(PersistenceBatch batch, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(batch);
        await using var connection = await database.OpenAsync(cancellationToken).ConfigureAwait(false);
        await using var transaction = (Microsoft.Data.Sqlite.SqliteTransaction)await connection.BeginTransactionAsync(cancellationToken).ConfigureAwait(false);
        // Deletes first: an Entity removed and placed again with the same Stable ID within one flush
        // is in both lists, and its new state must survive (the Entities are the ones alive now).
        foreach (var stableId in batch.RemovedEntities)
        {
            await WorldEntityRepository.DeleteAsync(transaction, batch.WorldId, stableId, cancellationToken).ConfigureAwait(false);
        }

        foreach (var entity in batch.Entities)
        {
            await WorldEntityRepository.UpsertAsync(transaction, batch.WorldId, entity, now, cancellationToken).ConfigureAwait(false);
        }

        foreach (var op in batch.EditOps)
        {
            await EditOpRepository.InsertAsync(transaction, batch.WorldId, op, now, replace: !batch.StrictEditSeqs, cancellationToken).ConfigureAwait(false);
        }

        // Compactions after the new ops: a folded layer replaces every row of its Chunk (M13 §13.5).
        foreach (var compaction in batch.Compactions)
        {
            await EditOpRepository.ReplaceChunkAsync(transaction, batch.WorldId, compaction.Chunk, compaction.Ops, now, cancellationToken).ConfigureAwait(false);
        }

        var compacted = batch.Compactions.ToDictionary(compaction => compaction.Chunk);
        foreach (var chunk in batch.EditOps.Select(op => op.Chunk).Concat(compacted.Keys).Distinct())
        {
            var lastSeq = batch.EditOps.Where(op => op.Chunk == chunk).Select(op => op.Seq).DefaultIfEmpty(0u).Max();
            uint? through = null;
            if (compacted.TryGetValue(chunk, out var compaction))
            {
                lastSeq = Math.Max(lastSeq, compaction.LastSeq);
                through = compaction.CompactedThrough;
            }

            await EditChunkRepository.RecordAsync(transaction, batch.WorldId, chunk, lastSeq, through, now, cancellationToken).ConfigureAwait(false);
        }

        foreach (var (name, value) in batch.WorldFlags)
        {
            await WorldFlagRepository.UpsertAsync(transaction, batch.WorldId, name, value, now, cancellationToken).ConfigureAwait(false);
        }

        foreach (var save in batch.Saves)
        {
            await PlayerSaveRepository.UpsertAsync(transaction, save, now, cancellationToken).ConfigureAwait(false);
        }

        await transaction.CommitAsync(cancellationToken).ConfigureAwait(false);
    }
}
