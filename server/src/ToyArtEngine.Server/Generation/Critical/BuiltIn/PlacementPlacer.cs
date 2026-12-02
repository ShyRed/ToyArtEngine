using ToyArtEngine.Protocol;
using ToyArtEngine.Server.World;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// The candidate loop of <c>placements@1</c> (M12 contract §8.3): seeded points on a 10 mm grid
/// inside the margin, accepted when they match <c>where</c>, keep their spacing from every accepted
/// object and their footprint from walls. One random stream for the whole step, in a fixed order.
/// </summary>
internal sealed class PlacementPlacer
{
    private const int ChunkMm = ChunkKey.ChunkSizeM * 1000;
    private const int GridMm = 10;
    private const int AttemptsPerObject = 30;
    private const int YawStepMdeg = 15000;

    private readonly CriticalGenerationContext _context;
    private readonly LayoutData? _layout;
    private readonly int[]? _heightsMm;
    private readonly int _samples;
    private readonly long _marginMm;
    private readonly SeededRandom _random;
    private readonly LayoutRoom? _startRoom;

    /// <summary>Creates the placer of one step.</summary>
    /// <param name="context">The generation context (its seed drives the random stream).</param>
    /// <param name="layout">The layout, or null.</param>
    /// <param name="heightsMm">The ground heights in mm, or null.</param>
    /// <param name="samples">The ground's samples per side.</param>
    /// <param name="marginMm">The distance kept from the Chunk edge.</param>
    public PlacementPlacer(CriticalGenerationContext context, LayoutData? layout, int[]? heightsMm, int samples, long marginMm)
    {
        _context = context;
        _layout = layout;
        _heightsMm = heightsMm;
        _samples = samples;
        _marginMm = marginMm;
        _random = new SeededRandom(context.Seed);
        _startRoom = layout is null ? null : Array.Find(layout.Rooms, room => room.Kind == "start");
    }

    /// <summary>The accepted objects; ids are 0..n−1 in acceptance order.</summary>
    public List<GameplayObject> Objects { get; } = [];

    /// <summary>Places up to <paramref name="count"/> objects of a kind in at most count · 30 attempts.</summary>
    /// <param name="kind">The object kind.</param>
    /// <param name="count">How many to place.</param>
    /// <param name="firstWhere">The rule for the first object (the start room for the first spawn point).</param>
    public void Place(PlacementKind kind, int count, PlacementWhere firstWhere)
    {
        var span = ChunkMm - (2 * _marginMm);
        if (span < 0)
        {
            return;
        }

        var placed = 0;
        for (var attempt = 0; attempt < count * AttemptsPerObject && placed < count; attempt++)
        {
            _context.Cancellation.ThrowIfCancellationRequested();
            var xMm = _marginMm + ((long)_random.Int(0, (int)(span / GridMm)) * GridMm);
            var zMm = _marginMm + ((long)_random.Int(0, (int)(span / GridMm)) * GridMm);
            if (!Matches(placed == 0 ? firstWhere : kind.Where, xMm, zMm) || !ClearOfWalls(xMm, zMm, kind.FootprintMm) || Crowded(xMm, zMm, kind.SpacingMm))
            {
                continue;
            }

            var id = (uint)Objects.Count;
            Objects.Add(new GameplayObject
            {
                Id = id,
                Type = kind.Type,
                Recipe = kind.Recipe,
                XMm = (int)xMm,
                YMm = GroundMm(xMm, zMm),
                ZMm = (int)zMm,
                YawMdeg = _random.Int(0, (360000 / YawStepMdeg) - 1) * YawStepMdeg,
                VariantSeed = SeedHierarchy.ObjectSeed(_context.Seed, id),
                Proxy = new ProxyShape { Kind = kind.Proxy.Kind, XMm = kind.Proxy.XMm, YMm = kind.Proxy.YMm, ZMm = kind.Proxy.ZMm },
                Loot = kind.Loot,
            });
            placed++;
        }
    }

    private bool Matches(PlacementWhere where, long xMm, long zMm)
    {
        if (_layout is null)
        {
            return true;
        }

        var cell = LayoutCells.At(_layout, xMm, zMm);
        return where switch
        {
            PlacementWhere.Rooms => cell == LayoutCells.Floor,
            PlacementWhere.Corridors => cell is LayoutCells.Corridor or LayoutCells.Door,
            PlacementWhere.Outside => cell == LayoutCells.Empty,
            PlacementWhere.StartRoom => _startRoom is not null && InRoom(_layout, _startRoom, xMm, zMm),
            _ => true,
        };
    }

    /// <summary>Not on a wall cell, and the footprint radius away from every wall cell.</summary>
    private bool ClearOfWalls(long xMm, long zMm, long footprintMm) =>
        _layout is null || IsClearOfWalls(_layout, xMm, zMm, footprintMm);

    /// <summary>True when a point is not on a wall cell and at least <paramref name="footprintMm"/> from every wall cell.</summary>
    /// <param name="layout">The layout.</param>
    /// <param name="xMm">Chunk-local x.</param>
    /// <param name="zMm">Chunk-local z.</param>
    /// <param name="footprintMm">The footprint radius.</param>
    /// <returns>Whether the point is clear.</returns>
    internal static bool IsClearOfWalls(LayoutData layout, long xMm, long zMm, long footprintMm) =>
        LayoutCells.At(layout, xMm, zMm) != LayoutCells.Wall
        && LayoutCells.NearestSquared(layout, xMm, zMm, footprintMm, cell => cell == LayoutCells.Wall) >= footprintMm * footprintMm;

    private bool Crowded(long xMm, long zMm, long spacingMm)
    {
        var limit = spacingMm * spacingMm;
        foreach (var other in Objects)
        {
            if (IntGeometry.DistanceSquared(xMm, zMm, other.XMm, other.ZMm) < limit)
            {
                return true;
            }
        }

        return false;
    }

    private int GroundMm(long xMm, long zMm)
    {
        if (_heightsMm is not null)
        {
            return IntGeometry.SampleHeightMm(_heightsMm, _samples, ChunkMm, xMm, zMm);
        }

        return _layout?.FloorMm ?? 0;
    }

    private static bool InRoom(LayoutData layout, LayoutRoom room, long xMm, long zMm)
    {
        var minX = layout.OriginXMm + ((long)room.X * layout.CellMm);
        var minZ = layout.OriginZMm + ((long)room.Z * layout.CellMm);
        return xMm >= minX && xMm < minX + ((long)room.Width * layout.CellMm)
            && zMm >= minZ && zMm < minZ + ((long)room.Depth * layout.CellMm);
    }
}
