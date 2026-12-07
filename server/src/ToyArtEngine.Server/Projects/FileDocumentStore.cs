using System.Security.Cryptography;
using System.Text;
using ToyArtEngine.Server.Documents;

namespace ToyArtEngine.Server.Projects;

/// <summary>
/// Files mode (§10.2, SRV-31, the Development default): documents live in the Game's content folder,
/// so edits land in git and Vite's content plugin reloads them. The Revision is
/// <c>sha256-&lt;hex&gt;</c> of the file bytes; there is no stored history. Writes are atomic
/// (temp file, flush, rename) and hold canonical JSON, so <c>deno task assets:check</c> accepts them.
/// </summary>
internal sealed class FileDocumentStore : IDocumentStore, IDisposable
{
    // On Windows the rename fails while another process (the Vite watcher reading the changed file,
    // a virus scanner) has the target open; attempt n waits n × the delay, about 0.9 s in all.
    private const int RenameAttempts = 8;
    private static readonly TimeSpan RenameRetryDelay = TimeSpan.FromMilliseconds(33);

    private readonly ContentFolderIndex _index;
    private readonly SemaphoreSlim _writeGate = new(1, 1);

    /// <summary>A store over a content folder.</summary>
    /// <param name="index">The index of the content folder.</param>
    public FileDocumentStore(ContentFolderIndex index)
    {
        ArgumentNullException.ThrowIfNull(index);
        _index = index;
    }

    /// <inheritdoc/>
    public string Mode => "files";

    /// <inheritdoc/>
    public string HistorySource => "git";

    /// <inheritdoc/>
    public async ValueTask<IReadOnlyList<DocumentSummary>> ListAsync(string? prefix, CancellationToken cancellationToken)
    {
        var documents = new List<DocumentSummary>();
        foreach (var file in _index.List())
        {
            if (DocumentIds.IsDocumentId(file.Id) && (prefix is null || file.Id.StartsWith(prefix, StringComparison.Ordinal)))
            {
                var bytes = await ReadIfPresentAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
                if (bytes is null)
                {
                    continue; // Deleted since the index listed it.
                }

                documents.Add(new DocumentSummary(file.Id, file.Type, CanonicalMessagePack.HashOf(bytes), DocumentSources.Files));
            }
        }

        return documents;
    }

    /// <inheritdoc/>
    public async ValueTask<StoredDocument?> GetAsync(string assetId, CancellationToken cancellationToken)
    {
        var file = _index.Find(assetId);
        if (file is null)
        {
            return null;
        }

        var bytes = await ReadIfPresentAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
        if (bytes is null)
        {
            return null; // Deleted since the index found it.
        }

        return new StoredDocument(file.Id, file.Type, Encoding.UTF8.GetString(bytes), CanonicalMessagePack.HashOf(bytes), DocumentSources.Files);
    }

    /// <inheritdoc/>
    public async ValueTask<SaveResult> SaveAsync(
        string assetId, CanonicalDocument document, string? expectedRevision, string? authorId, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(document);
        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var file = _index.Find(assetId);
            var current = file is null ? null : await RevisionOfAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
            var precondition = SaveResult.CheckPrecondition(current, expectedRevision);
            if (precondition is not null)
            {
                return precondition;
            }

            var path = file?.FullPath ?? _index.Resolve(DocumentIds.NewDocumentPath(assetId));
            if (file is null && File.Exists(path))
            {
                // Another file (without this id) already sits where the new document would go.
                return new SaveResult(SaveStatus.Conflict, await RevisionOfAsync(path, cancellationToken).ConfigureAwait(false));
            }

            var bytes = Encoding.UTF8.GetBytes(document.Text);
            var revision = CanonicalMessagePack.HashOf(bytes);
            if (revision != current)
            {
                await WriteAtomicAsync(path, bytes, cancellationToken).ConfigureAwait(false);
            }

            return new SaveResult(file is null ? SaveStatus.Created : SaveStatus.Updated, revision);
        }
        finally
        {
            _writeGate.Release();
        }
    }

    /// <inheritdoc/>
    public async ValueTask<SaveResult> DeleteAsync(string assetId, string expectedRevision, string? authorId, CancellationToken cancellationToken)
    {
        await _writeGate.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            var file = _index.Find(assetId);
            var current = file is null ? null : await RevisionOfAsync(file.FullPath, cancellationToken).ConfigureAwait(false);
            var precondition = SaveResult.CheckPrecondition(current, expectedRevision);
            if (precondition is not null)
            {
                return precondition;
            }

            File.Delete(file!.FullPath);
            return new SaveResult(SaveStatus.Deleted, null);
        }
        finally
        {
            _writeGate.Release();
        }
    }

    /// <inheritdoc/>
    public void Dispose() => _writeGate.Dispose();

    /// <inheritdoc/>
    public ValueTask<IReadOnlyList<RevisionInfo>> HistoryAsync(string assetId, CancellationToken cancellationToken) =>
        ValueTask.FromResult<IReadOnlyList<RevisionInfo>>([]);

    /// <summary>
    /// Writes <paramref name="bytes"/> to <c>&lt;path&gt;.tmp-&lt;random&gt;</c>, flushes it to disk and
    /// renames it over <paramref name="path"/> (retried up to three times over about 100 ms, for
    /// virus scanners and editors that hold the file briefly).
    /// </summary>
    /// <param name="path">The target file; its folder is created when missing.</param>
    /// <param name="bytes">The content.</param>
    /// <param name="cancellationToken">Aborts the write.</param>
    /// <returns>A task that completes when the file is in place.</returns>
    internal static async Task WriteAtomicAsync(string path, byte[] bytes, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var temp = path + ".tmp-" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));
        try
        {
            var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096, FileOptions.Asynchronous);
            await using (stream.ConfigureAwait(false))
            {
                await stream.WriteAsync(bytes, cancellationToken).ConfigureAwait(false);
                stream.Flush(flushToDisk: true);
            }

            for (var attempt = 1; ; attempt++)
            {
                try
                {
                    File.Move(temp, path, overwrite: true);
                    return;
                }
                catch (Exception exception) when (attempt < RenameAttempts && exception is IOException or UnauthorizedAccessException)
                {
                    await Task.Delay(RenameRetryDelay * attempt, cancellationToken).ConfigureAwait(false);
                }
            }
        }
        finally
        {
            if (File.Exists(temp))
            {
                File.Delete(temp);
            }
        }
    }

    /// <summary>The file's bytes, or null when it was deleted after the index listed it.</summary>
    /// <param name="path">The file.</param>
    /// <param name="cancellationToken">Aborts the read.</param>
    /// <returns>The bytes, or null.</returns>
    internal static async Task<byte[]?> ReadIfPresentAsync(string path, CancellationToken cancellationToken)
    {
        try
        {
            return await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    private static async Task<string> RevisionOfAsync(string path, CancellationToken cancellationToken) =>
        CanonicalMessagePack.HashOf(await File.ReadAllBytesAsync(path, cancellationToken).ConfigureAwait(false));
}
