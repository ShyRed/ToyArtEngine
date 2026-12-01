using System.Diagnostics;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The graceful shutdown of Rooms and the writer (M10 contract §10.7 steps 2–3): every Room gets a
/// <see cref="ShutdownCommand"/> (final batch of all dirty records, every member's Player save, then
/// <c>Disconnect{serverShutdown}</c>), then the writer drains. Both share one budget; past it TAE8939
/// lists the Rooms and batches that were not written.
/// </summary>
/// <param name="rooms">The Room manager.</param>
/// <param name="writer">The persistence writer.</param>
/// <param name="time">The clock of the budget.</param>
/// <param name="loggers">The logger factory (category <c>ToyArtEngine.Storage</c>).</param>
internal sealed class RoomShutdown(RoomManager rooms, PersistenceWriter writer, TimeProvider time, ILoggerFactory loggers) : IRoomShutdown
{
    private readonly ILogger _logger = loggers.CreateLogger(ToyArtLogCategories.Storage);

    /// <inheritdoc/>
    public async Task ShutdownAsync(TimeSpan budget, CancellationToken cancellationToken)
    {
        var started = Stopwatch.GetTimestamp();
        var open = rooms.Rooms.Where(room => !room.IsClosed).ToList();
        var done = open.Select(room =>
        {
            var completion = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            room.Post(new ShutdownCommand(completion));
            return (Room: room, Done: completion.Task);
        }).ToList();

        var unwritten = new List<string>();
        try
        {
            await Task.WhenAll(done.Select(entry => entry.Done)).WaitAsync(budget, time, cancellationToken).ConfigureAwait(false);
        }
        catch (TimeoutException)
        {
            unwritten.AddRange(done.Where(entry => !entry.Done.IsCompleted).Select(entry => $"Room {entry.Room.Id} (final batch not queued)"));
        }

        var remaining = budget - Stopwatch.GetElapsedTime(started);
        unwritten.AddRange(await writer.DrainAsync(remaining > TimeSpan.Zero ? remaining : TimeSpan.Zero, cancellationToken).ConfigureAwait(false));
        if (unwritten.Count > 0)
        {
            var error = ServerErrors.ShutdownIncomplete(budget, unwritten);
            PersistenceLog.ShutdownIncomplete(_logger, error.Code, error.What);
            return;
        }

        var elapsedMs = (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds;
        PersistenceLog.ShutdownComplete(_logger, open.Count, elapsedMs);
    }
}
