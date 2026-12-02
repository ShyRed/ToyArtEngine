using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// The grid algorithm of <c>layout@1</c> (M12 contract §8.2), all integer: seeded rooms, a minimum
/// spanning tree of L-shaped corridors plus loops, doors where corridors enter rooms, then walls on
/// every empty cell next to a walkable one. Rooms keep one cell from the grid edge so walls fit.
/// </summary>
/// <param name="columns">Grid width in cells.</param>
/// <param name="rows">Grid depth in cells.</param>
internal sealed class LayoutCarver(int columns, int rows)
{
    private readonly List<(int Column, int Row)> _doors = [];

    /// <summary>The cells, row-major (z rows, x columns), <see cref="LayoutCells"/> values.</summary>
    public byte[] Cells { get; } = new byte[columns * rows];

    /// <summary>The rooms in placement order (ids 0..n−1).</summary>
    public List<LayoutRoom> Rooms { get; } = [];

    /// <summary>Places up to <paramref name="count"/> rooms in at most count · 8 attempts and names start and end.</summary>
    /// <param name="random">The step's random stream.</param>
    /// <param name="count">Rooms wanted.</param>
    /// <param name="roomMin">Smallest side in cells.</param>
    /// <param name="roomMax">Largest side in cells.</param>
    public void PlaceRooms(SeededRandom random, int count, int roomMin, int roomMax)
    {
        var widest = Math.Min(roomMax, columns - 2);
        var deepest = Math.Min(roomMax, rows - 2);
        for (var attempt = 0; attempt < count * 8 && Rooms.Count < count; attempt++)
        {
            var width = random.Int(Math.Min(roomMin, widest), widest);
            var depth = random.Int(Math.Min(roomMin, deepest), deepest);
            var x = random.Int(1, columns - 1 - width);
            var z = random.Int(1, rows - 1 - depth);
            if (!Rooms.Exists(room => TooClose(room, x, z, width, depth)))
            {
                Rooms.Add(new LayoutRoom { Id = Rooms.Count, X = x, Z = z, Width = width, Depth = depth, Kind = "room" });
            }
        }

        foreach (var room in Rooms)
        {
            Fill(room.X, room.Z, room.Width, room.Depth, LayoutCells.Floor);
        }

        NameStartAndEnd();
    }

    /// <summary>Carves the spanning tree (Prim from room 0) and then <paramref name="loops"/> shortest extra edges.</summary>
    /// <param name="random">The step's random stream (one bit per corridor picks its bend).</param>
    /// <param name="loops">Extra corridors beyond the tree.</param>
    /// <param name="width">Corridor width in cells.</param>
    public void CarveCorridors(SeededRandom random, int loops, int width)
    {
        var tree = SpanningTree();
        var extra = new List<(long Length, int A, int B)>();
        for (var a = 0; a < Rooms.Count; a++)
        {
            for (var b = a + 1; b < Rooms.Count; b++)
            {
                if (!tree.Contains((a, b)))
                {
                    extra.Add((Distance(a, b), a, b));
                }
            }
        }

        extra.Sort();
        foreach (var (a, b) in tree)
        {
            Carve(random, a, b, width);
        }

        foreach (var (_, a, b) in extra.Take(loops))
        {
            Carve(random, a, b, width);
        }
    }

    /// <summary>Marks the doors, then turns every empty cell 8-adjacent to a walkable cell into a wall.</summary>
    public void AddDoorsAndWalls()
    {
        foreach (var (column, row) in _doors)
        {
            Cells[(row * columns) + column] = LayoutCells.Door;
        }

        for (var row = 0; row < rows; row++)
        {
            for (var column = 0; column < columns; column++)
            {
                if (Cells[(row * columns) + column] == LayoutCells.Empty && NextToWalkable(column, row))
                {
                    Cells[(row * columns) + column] = LayoutCells.Wall;
                }
            }
        }
    }

    /// <summary>Prim's tree over room centres by Manhattan distance; ties go to the lower ids.</summary>
    private List<(int A, int B)> SpanningTree()
    {
        var edges = new List<(int A, int B)>();
        var inTree = new bool[Rooms.Count];
        if (Rooms.Count > 0)
        {
            inTree[0] = true;
        }

        for (var added = 1; added < Rooms.Count; added++)
        {
            (long Length, int To, int From) best = (long.MaxValue, int.MaxValue, int.MaxValue);
            for (var to = 0; to < Rooms.Count; to++)
            {
                if (inTree[to])
                {
                    continue;
                }

                for (var from = 0; from < Rooms.Count; from++)
                {
                    if (inTree[from] && (Distance(from, to), to, from).CompareTo(best) < 0)
                    {
                        best = (Distance(from, to), to, from);
                    }
                }
            }

            inTree[best.To] = true;
            edges.Add((Math.Min(best.From, best.To), Math.Max(best.From, best.To)));
        }

        return edges;
    }

    /// <summary>One L-shaped corridor between room centres, with a door candidate at each end.</summary>
    private void Carve(SeededRandom random, int a, int b, int width)
    {
        var horizontalFirst = (random.NextUInt32() & 1) == 1;
        var (ax, az) = Centre(Rooms[a]);
        var (bx, bz) = Centre(Rooms[b]);
        var path = new List<(int Column, int Row)>();
        var bendX = horizontalFirst ? bx : ax;
        var bendZ = horizontalFirst ? az : bz;
        AddSegment(path, ax, az, bendX, bendZ);
        AddSegment(path, bendX, bendZ, bx, bz);
        path.Add((bx, bz));
        foreach (var (column, row) in path)
        {
            for (var dz = 0; dz < width; dz++)
            {
                for (var dx = 0; dx < width; dx++)
                {
                    var x = Math.Min(column + dx, columns - 2);
                    var z = Math.Min(row + dz, rows - 2);
                    if (Cells[(z * columns) + x] == LayoutCells.Empty)
                    {
                        Cells[(z * columns) + x] = LayoutCells.Corridor;
                    }
                }
            }
        }

        AddDoor(path, Rooms[a]);
        path.Reverse();
        AddDoor(path, Rooms[b]);
    }

    /// <summary>The first centreline cell outside the room becomes a door when it is a corridor cell.</summary>
    private void AddDoor(List<(int Column, int Row)> path, LayoutRoom room)
    {
        foreach (var (column, row) in path)
        {
            if (Inside(room, column, row))
            {
                continue;
            }

            if (Cells[(row * columns) + column] == LayoutCells.Corridor && !_doors.Contains((column, row)))
            {
                _doors.Add((column, row));
            }

            return;
        }
    }

    /// <summary>The start room is room 0; the end room is the farthest from it (lowest id on ties).</summary>
    private void NameStartAndEnd()
    {
        if (Rooms.Count == 0)
        {
            return;
        }

        Rooms[0].Kind = "start";
        var end = -1;
        long farthest = -1;
        for (var id = 1; id < Rooms.Count; id++)
        {
            if (Distance(0, id) > farthest)
            {
                farthest = Distance(0, id);
                end = id;
            }
        }

        if (end > 0)
        {
            Rooms[end].Kind = "end";
        }
    }

    private static void AddSegment(List<(int Column, int Row)> path, int fromX, int fromZ, int toX, int toZ)
    {
        var stepX = Math.Sign(toX - fromX);
        var stepZ = Math.Sign(toZ - fromZ);
        for (int x = fromX, z = fromZ; x != toX || z != toZ; x += stepX, z += stepZ)
        {
            path.Add((x, z));
        }
    }

    private static bool TooClose(LayoutRoom room, int x, int z, int width, int depth) =>
        x < room.X + room.Width + 1 && room.X < x + width + 1 && z < room.Z + room.Depth + 1 && room.Z < z + depth + 1;

    private static bool Inside(LayoutRoom room, int column, int row) =>
        column >= room.X && column < room.X + room.Width && row >= room.Z && row < room.Z + room.Depth;

    private static (int Column, int Row) Centre(LayoutRoom room) => (room.X + (room.Width / 2), room.Z + (room.Depth / 2));

    private long Distance(int a, int b)
    {
        var (ax, az) = Centre(Rooms[a]);
        var (bx, bz) = Centre(Rooms[b]);
        return Math.Abs(ax - bx) + Math.Abs(az - bz);
    }

    private void Fill(int x, int z, int width, int depth, byte value)
    {
        for (var row = z; row < z + depth; row++)
        {
            for (var column = x; column < x + width; column++)
            {
                Cells[(row * columns) + column] = value;
            }
        }
    }

    private bool NextToWalkable(int column, int row)
    {
        for (var dz = -1; dz <= 1; dz++)
        {
            for (var dx = -1; dx <= 1; dx++)
            {
                var x = column + dx;
                var z = row + dz;
                if (x >= 0 && z >= 0 && x < columns && z < rows && LayoutCells.IsWalkable(Cells[(z * columns) + x]))
                {
                    return true;
                }
            }
        }

        return false;
    }
}
