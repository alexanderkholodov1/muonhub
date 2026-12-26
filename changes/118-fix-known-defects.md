# Event files read by their time, and forms that never create twice

- Coincidences from files: the time comes from the right column of a detector's file, or from the raw files the
  agent keeps. Before, the number of the event could be taken as its time. Files timed by different clocks are
  refused, with the reason.
- Sending again a form whose answer was lost no longer creates a second station, device or stream, and what is
  saved is what the form says the last time.
- Agent: a sign-in that fails without network no longer stops the automatic retries, and signing out holds even
  while a retry is waiting for its answer.
- Seismic channel: a result can no longer appear under another plan opened while it was computed.
- When a page fails, it says so and offers to try again.
