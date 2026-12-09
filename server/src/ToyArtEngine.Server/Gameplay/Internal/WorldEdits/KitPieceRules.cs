using System.Globalization;
using System.Text.RegularExpressions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Gameplay.Internal.WorldEdits;

/// <summary>The identity of one Kit Piece cell in a Chunk: its Kit Set, grid and cell (the piece and rotation are its content).</summary>
/// <param name="Kit">The Kit Set name.</param>
/// <param name="CellSizeMm">The cell edge in mm.</param>
/// <param name="LayerHeightMm">The layer height in mm.</param>
/// <param name="X">The cell column.</param>
/// <param name="Y">The layer.</param>
/// <param name="Z">The cell row.</param>
internal readonly record struct KitCellKey(string Kit, int CellSizeMm, int LayerHeightMm, int X, int Y, int Z)
{
    /// <summary>The cell an edit addresses.</summary>
    /// <param name="edit">The edit.</param>
    /// <returns>The key.</returns>
    public static KitCellKey Of(KitPieceEdit edit) => new(edit.Kit, edit.CellSizeMm, edit.LayerHeightMm, edit.X, edit.Y, edit.Z);
}

/// <summary>
/// The rules of Kit Piece edits (M13 contract §13.4): the Kit Piece kinds (a mirror of
/// <c>KIT_PIECE_KINDS</c> in <c>packages/procgen/src/kit/kit_piece_kinds.ts</c>; a test compares
/// them), the Kit Set name rule (a Generator Preset name, <c>RECIPE_NAME_PATTERN</c>), the
/// protocol's ranges and the cell lying inside its Chunk.
/// </summary>
internal static partial class KitPieceRules
{
    /// <summary>The <c>piece</c> that lets clients auto-tile the cell.</summary>
    public const string AutoPiece = "auto";

    /// <summary>The longest Kit Set name (<c>KitPieceEdit.kit</c>).</summary>
    public const int MaxKitLength = 128;

    /// <summary>Every Kit Piece kind, in the order of <c>KIT_PIECE_KINDS</c>.</summary>
    public static IReadOnlyList<string> Kinds { get; } = ["floor", "wall", "corner", "ramp", "stair", "roof", "fence", "path", "scallopedLedge", "roundedStoneLedge"];

    /// <summary>The protocol form of a cell given in metres (rounded to whole mm).</summary>
    /// <param name="cell">The cell.</param>
    /// <param name="remove">True to clear the cell.</param>
    /// <returns>The edit.</returns>
    public static KitPieceEdit ToEdit(KitPieceCell cell, bool remove)
    {
        ArgumentNullException.ThrowIfNull(cell);
        return new KitPieceEdit
        {
            Kit = cell.Kit ?? "",
            CellSizeMm = TerrainBrushMath.RoundAwayFromZero(cell.CellSize * 1000),
            LayerHeightMm = TerrainBrushMath.RoundAwayFromZero(cell.LayerHeight * 1000),
            X = cell.X,
            Y = cell.Y,
            Z = cell.Z,
            Piece = remove ? AutoPiece : cell.Piece ?? "",
            Rotation = remove ? 0 : cell.Rotation,
            Remove = remove,
        };
    }

    /// <summary>Checks an edit; throws TAE8954 naming the first problem.</summary>
    /// <param name="edit">The edit.</param>
    /// <exception cref="ToyArtException">TAE8954.</exception>
    public static void Validate(KitPieceEdit edit)
    {
        ArgumentNullException.ThrowIfNull(edit);
        if (edit.Kit.Length > MaxKitLength || !KitSetName().IsMatch(edit.Kit))
        {
            throw ServerErrors.InvalidEdit($"\"{edit.Kit}\" is not a Kit Set name (a Generator Preset name such as kit.hedge)");
        }

        if (edit.CellSizeMm is < 250 or > 8000 || edit.LayerHeightMm is < 100 or > 8000)
        {
            throw ServerErrors.InvalidEdit(string.Create(
                CultureInfo.InvariantCulture, $"the cell size {edit.CellSizeMm} mm (250..8000) or layer height {edit.LayerHeightMm} mm (100..8000) is out of range"));
        }

        var columns = ChunkKey.ChunkSizeM * 1000 / edit.CellSizeMm;
        if (edit.X < 0 || edit.Z < 0 || (long)edit.X * edit.CellSizeMm >= ChunkKey.ChunkSizeM * 1000L || (long)edit.Z * edit.CellSizeMm >= ChunkKey.ChunkSizeM * 1000L)
        {
            throw ServerErrors.InvalidEdit(string.Create(
                CultureInfo.InvariantCulture, $"the cell ({edit.X}, {edit.Z}) is outside the Chunk (0 ≤ x, z < {columns} cells of {edit.CellSizeMm} mm)"));
        }

        if (edit.Y is < -4096 or > 4095)
        {
            throw ServerErrors.InvalidEdit(string.Create(CultureInfo.InvariantCulture, $"the layer {edit.Y} is outside -4096..4095"));
        }

        if (edit.Piece != AutoPiece && !Kinds.Contains(edit.Piece, StringComparer.Ordinal))
        {
            throw ServerErrors.InvalidEdit($"\"{edit.Piece}\" is not \"auto\" or a Kit Piece kind ({string.Join(", ", Kinds)})");
        }

        if (edit.Rotation is < 0 or > 3)
        {
            throw ServerErrors.InvalidEdit(string.Create(CultureInfo.InvariantCulture, $"the rotation {edit.Rotation} is not 0..3 quarter turns"));
        }
    }

    /// <summary>The Kit Set name rule: <c>RECIPE_NAME_PATTERN</c> of <c>@toyart/procgen</c>.</summary>
    [GeneratedRegex("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$", RegexOptions.CultureInvariant)]
    private static partial Regex KitSetName();
}
