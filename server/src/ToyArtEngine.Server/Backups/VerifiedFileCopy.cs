using System.Security.Cryptography;

namespace ToyArtEngine.Server.Backups;

/// <summary>
/// File copies that never leave a half-written or wrong file behind: bytes go to a temp file next to
/// the destination while they are hashed, and the temp file is renamed only when the hash matches.
/// An existing destination is never replaced (invariant I4).
/// </summary>
internal static class VerifiedFileCopy
{
    private const int BufferSize = 81920;

    /// <summary>Lower-case hex SHA-256 of a file.</summary>
    /// <param name="path">The file.</param>
    /// <param name="cancellationToken">Aborts the read.</param>
    /// <returns>The hash.</returns>
    public static async Task<string> HashAsync(string path, CancellationToken cancellationToken)
    {
        var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, BufferSize, FileOptions.Asynchronous);
        await using (file.ConfigureAwait(false))
        {
            return Convert.ToHexStringLower(await SHA256.HashDataAsync(file, cancellationToken).ConfigureAwait(false));
        }
    }

    /// <summary>
    /// Copies <paramref name="source"/> to <paramref name="destination"/> when its SHA-256 is
    /// <paramref name="expectedSha256"/>. Does nothing when the destination exists.
    /// </summary>
    /// <param name="source">The file to copy.</param>
    /// <param name="destination">The new file; its folder is created.</param>
    /// <param name="expectedSha256">The lower-case hex SHA-256 the bytes must have.</param>
    /// <param name="cancellationToken">Aborts the copy (the temp file is deleted).</param>
    /// <returns>False when the bytes do not match the hash (nothing was written).</returns>
    public static async Task<bool> CopyAsync(string source, string destination, string expectedSha256, CancellationToken cancellationToken)
    {
        if (File.Exists(destination))
        {
            return true;
        }

        Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
        var temp = destination + ".tmp-" + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));
        var moved = false;
        try
        {
            string actual;
            var input = new FileStream(source, FileMode.Open, FileAccess.Read, FileShare.Read, BufferSize, FileOptions.Asynchronous);
            await using (input.ConfigureAwait(false))
            {
                var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, BufferSize, FileOptions.Asynchronous);
                await using (output.ConfigureAwait(false))
                {
                    actual = await CopyHashingAsync(input, output, cancellationToken).ConfigureAwait(false);
                }
            }

            if (actual != expectedSha256)
            {
                return false;
            }

            MoveWithoutReplacing(temp, destination);
            moved = true;
            return true;
        }
        finally
        {
            if (!moved)
            {
                File.Delete(temp);
            }
        }
    }

    /// <summary>Renames a finished temp file; when another writer created the destination first, the temp file is dropped.</summary>
    /// <param name="temp">The finished file.</param>
    /// <param name="destination">Its final name.</param>
    public static void MoveWithoutReplacing(string temp, string destination)
    {
        try
        {
            File.Move(temp, destination, overwrite: false);
        }
        catch (IOException) when (File.Exists(destination))
        {
            File.Delete(temp);
        }
    }

    /// <summary>Copies a stream and returns the lower-case hex SHA-256 of what was copied.</summary>
    /// <param name="input">The bytes.</param>
    /// <param name="output">Where they go.</param>
    /// <param name="cancellationToken">Aborts the copy.</param>
    /// <returns>The hash.</returns>
    public static async Task<string> CopyHashingAsync(Stream input, Stream output, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);
        ArgumentNullException.ThrowIfNull(output);
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[BufferSize];
        int read;
        while ((read = await input.ReadAsync(buffer, cancellationToken).ConfigureAwait(false)) > 0)
        {
            hash.AppendData(buffer, 0, read);
            await output.WriteAsync(buffer.AsMemory(0, read), cancellationToken).ConfigureAwait(false);
        }

        return Convert.ToHexStringLower(hash.GetHashAndReset());
    }
}
