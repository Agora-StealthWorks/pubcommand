import { defineJob } from "@/lib/jobs/types";
import { resyncAllRooms } from "@/features/rooms/calendar-sync";

/** Webinar Rooms whose countdown follows a Calendar event get that event's current start (catches anything a save missed). */
export const roomsCalendarSync = defineJob({
  name: "rooms.calendar-sync",
  description: "Copy Calendar event start times into the Webinar Rooms that follow them.",
  schedule: "41 3 * * *",
  async run() {
    return resyncAllRooms();
  },
});
