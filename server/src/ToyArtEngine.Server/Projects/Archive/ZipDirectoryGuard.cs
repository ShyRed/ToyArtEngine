using System.Buffers.Binary;
using System.Globalization;

namespace ToyArtEngine.Server.Projects.Archive;

/// <summary>
/// Counts the entries of a zip's central directory from its raw records, before
/// <see cref="System.IO.Compression.ZipArchive"/> turns each one into an object (M17 contract §11.3):
/// an archive of millions of tiny central directory records is refused after reading at most
/// <see cref="ProjectArchiveFormat.MaxEntries"/> + 1 of them, with constant memory.
/// </summary>
internal static class ZipDirectoryGuard
{
    private const uint EndOfDirectorySignature = 0x06054b50;
    private const uint Zip64LocatorSignature = 0x07064b50;
    private const uint Zip64EndOfDirectorySignature = 0x06064b50;
    private const uint DirectoryRecordSignature = 0x02014b50;
    private const int EndOfDirectorySize = 22;
    private const int Zip64LocatorSize = 20;
    private const int Zip64EndOfDirectorySize = 56;
    private const int DirectoryRecordSize = 46;
    private const int MaxCommentSize = ushort.MaxValue;

    /// <summary>Null when the zip has at most <paramref name="maxEntries"/> entries, else the problem.</summary>
    /// <param name="zip">The seekable archive.</param>
    /// <param name="maxEntries">The most entries allowed.</param>
    /// <returns>The problem (for the path <c>""</c>), or null.</returns>
    public static string? Check(Stream zip, int maxEntries)
    {
        ArgumentNullException.ThrowIfNull(zip);
        var start = zip.Position;
        try
        {
            if (FindDirectory(zip) is not var (declared, offset, size))
            {
                return "is not a zip archive";
            }

            if (declared > (ulong)maxEntries)
            {
                return TooMany(maxEntries);
            }

            return CountRecords(zip, offset, size, maxEntries);
        }
        finally
        {
            zip.Position = start;
        }
    }

    /// <summary>The declared entry count, offset and size of the central directory, or null when there is none.</summary>
    private static (ulong Entries, long Offset, long Size)? FindDirectory(Stream zip)
    {
        var length = zip.Length;
        if (length < EndOfDirectorySize)
        {
            return null;
        }

        var tailLength = (int)Math.Min(length, EndOfDirectorySize + MaxCommentSize);
        var tail = new byte[tailLength];
        zip.Position = length - tailLength;
        zip.ReadExactly(tail);
        for (var at = tailLength - EndOfDirectorySize; at >= 0; at--)
        {
            if (BinaryPrimitives.ReadUInt32LittleEndian(tail.AsSpan(at)) != EndOfDirectorySignature)
            {
                continue;
            }

            var record = tail.AsSpan(at, EndOfDirectorySize);
            ulong entries = BinaryPrimitives.ReadUInt16LittleEndian(record[10..]);
            long size = BinaryPrimitives.ReadUInt32LittleEndian(record[12..]);
            long offset = BinaryPrimitives.ReadUInt32LittleEndian(record[16..]);
            if (entries == ushort.MaxValue || size == uint.MaxValue || offset == uint.MaxValue)
            {
                return FindZip64Directory(zip, length - tailLength + at);
            }

            return (entries, offset, size);
        }

        return null;
    }

    private static (ulong Entries, long Offset, long Size)? FindZip64Directory(Stream zip, long endOfDirectory)
    {
        if (endOfDirectory < Zip64LocatorSize)
        {
            return null;
        }

        var locator = new byte[Zip64LocatorSize];
        zip.Position = endOfDirectory - Zip64LocatorSize;
        zip.ReadExactly(locator);
        if (BinaryPrimitives.ReadUInt32LittleEndian(locator) != Zip64LocatorSignature)
        {
            return null;
        }

        var recordOffset = BinaryPrimitives.ReadUInt64LittleEndian(locator.AsSpan(8));
        if (recordOffset > (ulong)(zip.Length - Zip64EndOfDirectorySize))
        {
            return null;
        }

        var record = new byte[Zip64EndOfDirectorySize];
        zip.Position = (long)recordOffset;
        zip.ReadExactly(record);
        if (BinaryPrimitives.ReadUInt32LittleEndian(record) != Zip64EndOfDirectorySignature)
        {
            return null;
        }

        var entries = BinaryPrimitives.ReadUInt64LittleEndian(record.AsSpan(32));
        var size = BinaryPrimitives.ReadUInt64LittleEndian(record.AsSpan(40));
        var offset = BinaryPrimitives.ReadUInt64LittleEndian(record.AsSpan(48));
        return size > long.MaxValue || offset > long.MaxValue ? null : (entries, (long)offset, (long)size);
    }

    /// <summary>
    /// Walks the records of the central directory like ZipArchive does: from its start until a record
    /// does not begin with the signature, whatever size the end record declares. Stops one past the limit.
    /// </summary>
    private static string? CountRecords(Stream zip, long offset, long size, int maxEntries)
    {
        if (offset < 0 || size < 0 || offset > zip.Length)
        {
            return "is not a zip archive";
        }

        var header = new byte[DirectoryRecordSize];
        var position = offset;
        var count = 0;
        while (position + DirectoryRecordSize <= zip.Length)
        {
            zip.Position = position;
            zip.ReadExactly(header);
            if (BinaryPrimitives.ReadUInt32LittleEndian(header) != DirectoryRecordSignature)
            {
                break; // ZipArchive reports a damaged directory itself.
            }

            if (++count > maxEntries)
            {
                return TooMany(maxEntries);
            }

            position += DirectoryRecordSize
                + BinaryPrimitives.ReadUInt16LittleEndian(header.AsSpan(28))
                + BinaryPrimitives.ReadUInt16LittleEndian(header.AsSpan(30))
                + BinaryPrimitives.ReadUInt16LittleEndian(header.AsSpan(32));
        }

        return null;
    }

    private static string TooMany(int maxEntries) =>
        string.Create(CultureInfo.InvariantCulture, $"has more than {maxEntries} entries");
}
