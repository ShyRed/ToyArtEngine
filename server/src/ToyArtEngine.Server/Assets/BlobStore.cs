using System.Security.Cryptography;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Assets;

/// <summary>A received upload in the temp folder, not yet validated; the caller deletes it.</summary>
/// <param name="Path">The temp file.</param>
/// <param name="Length">Its size in bytes.</param>
/// <param name="Sha256">Lower-case hex SHA-256 of its bytes.</param>
internal sealed record TempUpload(string Path, long Length, string Sha256);

/// <summary>
/// The content-addressed blob folder of uploads (§11.2 step 5): <c>&lt;DataRoot&gt;/blobs/&lt;hex[0..2]&gt;/&lt;hex&gt;</c>,
/// plus <c>&lt;DataRoot&gt;/tmp/</c> for bodies being received and validated. Bytes reach the blob
/// folder only after validation (S5); the data root is never inside the web root.
/// </summary>
internal sealed partial class BlobStore
{
    private const int LockStripes = 64;

    private readonly SemaphoreSlim[] _hashLocks = Enumerable.Range(0, LockStripes).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    /// <summary>A store under the database's data root.</summary>
    /// <param name="database">The database (its <see cref="SqliteDatabase.DataRoot"/> is the data root).</param>
    public BlobStore(SqliteDatabase database)
    {
        ArgumentNullException.ThrowIfNull(database);
        TempFolder = Path.Combine(database.DataRoot, "tmp");
        BlobFolder = Path.Combine(database.DataRoot, "blobs");
    }

    /// <summary>Where bodies are received before validation.</summary>
    public string TempFolder { get; }

    /// <summary>The root of the stored blobs.</summary>
    public string BlobFolder { get; }

    /// <summary>True for a 64-character lower-case hex SHA-256.</summary>
    /// <param name="hex">The candidate.</param>
    /// <returns>Whether it names a blob.</returns>
    public static bool IsSha256Hex(string? hex) => hex is not null && Sha256Pattern().IsMatch(hex);

    /// <summary>
    /// Streams a request body into a new temp file while counting and hashing it; deletes the file and
    /// returns null as soon as it exceeds <paramref name="maxBytes"/> (chunked bodies have no length).
    /// </summary>
    /// <param name="body">The request body.</param>
    /// <param name="maxBytes">The largest accepted upload.</param>
    /// <param name="cancellationToken">Aborts the transfer (the temp file is deleted).</param>
    /// <returns>The received upload, or null when it is too large.</returns>
    public async Task<TempUpload?> ReceiveAsync(Stream body, long maxBytes, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(body);
        Directory.CreateDirectory(TempFolder);
        var path = Path.Combine(TempFolder, Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16)));
        var completed = false;
        try
        {
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            long length = 0;
            var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, FileOptions.Asynchronous);
            await using (file.ConfigureAwait(false))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = await body.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
                {
                    length += read;
                    if (length > maxBytes)
                    {
                        return null;
                    }

                    hash.AppendData(buffer, 0, read);
                    await file.WriteAsync(buffer.AsMemory(0, read), cancellationToken).ConfigureAwait(false);
                }
            }

            completed = true;
            return new TempUpload(path, length, Convert.ToHexStringLower(hash.GetHashAndReset()));
        }
        finally
        {
            if (!completed)
            {
                File.Delete(path);
            }
        }
    }

    /// <summary>Moves a validated temp file to its blob path (an existing blob with that hash is kept, the temp file deleted).</summary>
    /// <param name="upload">The validated upload.</param>
    public void Commit(TempUpload upload)
    {
        ArgumentNullException.ThrowIfNull(upload);
        var path = PathOf(upload.Sha256);
        if (File.Exists(path))
        {
            File.Delete(upload.Path);
            return;
        }

        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        try
        {
            File.Move(upload.Path, path);
        }
        catch (IOException) when (File.Exists(path))
        {
            File.Delete(upload.Path); // A concurrent upload of the same bytes won the move.
        }
    }

    /// <summary>The path of the blob with this hash.</summary>
    /// <param name="sha256">Lower-case hex SHA-256 (<see cref="IsSha256Hex"/>).</param>
    /// <returns>The blob path (it may not exist).</returns>
    public string PathOf(string sha256)
    {
        if (!IsSha256Hex(sha256))
        {
            throw new ArgumentException("Not a lower-case hex SHA-256.", nameof(sha256));
        }

        return Path.Combine(BlobFolder, sha256[..2], sha256);
    }

    /// <summary>Deletes the blob with this hash, if it exists.</summary>
    /// <param name="sha256">Lower-case hex SHA-256.</param>
    public void Delete(string sha256) => File.Delete(PathOf(sha256));

    /// <summary>
    /// Takes the lock of a hash. Blobs are shared by every row with the same bytes, so the steps that
    /// decide whether a blob stays (an upload's <see cref="Commit"/> through its row insert, a delete's
    /// reference check through <see cref="Delete"/>) run under it. Hashes share 64 striped locks.
    /// </summary>
    /// <param name="sha256">Lower-case hex SHA-256 (<see cref="IsSha256Hex"/>).</param>
    /// <param name="cancellationToken">Aborts the wait.</param>
    /// <returns>The held lock; dispose it to release.</returns>
    public async Task<IDisposable> LockAsync(string sha256, CancellationToken cancellationToken)
    {
        if (!IsSha256Hex(sha256))
        {
            throw new ArgumentException("Not a lower-case hex SHA-256.", nameof(sha256));
        }

        var gate = _hashLocks[Convert.ToInt32(sha256[..2], 16) % LockStripes];
        await gate.WaitAsync(cancellationToken).ConfigureAwait(false);
        return new Release(gate);
    }

    [GeneratedRegex("^[0-9a-f]{64}$")]
    private static partial Regex Sha256Pattern();

    private sealed class Release(SemaphoreSlim gate) : IDisposable
    {
        private int _released;

        public void Dispose()
        {
            if (Interlocked.Exchange(ref _released, 1) == 0)
            {
                gate.Release();
            }
        }
    }
}
