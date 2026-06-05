export class RealtimeDataGenerator {
  constructor(staffList) {
    this.staffList = Array.isArray(staffList) ? staffList.slice() : [];
    this.listeners = new Map();
    this.intervalId = null;
    this.latestSnapshot = this.buildSnapshot();
  }

  startLiveStream() {
    if (this.intervalId) {
      return;
    }

    this.intervalId = setInterval(() => {
      this.latestSnapshot = this.buildSnapshot();
      this.listeners.forEach((listener) => {
        try {
          listener(this.latestSnapshot);
        } catch (_error) {
          // Ignore listener failures so the stream remains available.
        }
      });
    }, 15000);
  }

  getLatestSnapshot() {
    if (!this.latestSnapshot) {
      this.latestSnapshot = this.buildSnapshot();
    }

    return this.latestSnapshot;
  }

  subscribe(sessionId, listener) {
    const key = String(sessionId || Date.now());
    this.listeners.set(key, listener);

    return () => {
      this.listeners.delete(key);
    };
  }

  buildSnapshot() {
    const timestamp = new Date().toISOString();
    const activeStaff = this.staffList.filter((item, index) => (index + new Date().getMinutes()) % 5 !== 0);
    const departmentTotals = activeStaff.reduce((acc, item) => {
      const department = String(item.department || "Operations");
      acc[department] = (acc[department] || 0) + 1;
      return acc;
    }, {});

    const alerts = [];
    Object.entries(departmentTotals).forEach(([department, total]) => {
      if (total <= 1) {
        alerts.push(`${department} coverage is critically low.`);
      }
    });

    return {
      timestamp,
      data: {
        activeHeadcount: activeStaff.length,
        departments: departmentTotals,
        alerts,
        shiftLoad: {
          Day: activeStaff.filter((item) => item.shift === "Day").length,
          Evening: activeStaff.filter((item) => item.shift === "Evening").length,
          Night: activeStaff.filter((item) => item.shift === "Night").length
        }
      }
    };
  }
}