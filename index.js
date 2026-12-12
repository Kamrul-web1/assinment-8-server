
import express from "express";
import cors from "cors";
import "dotenv/config";
import { MongoClient, ObjectId } from "mongodb";

const PORT = 5000;

const app = express();

// Middleware
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    credentials: true,
  })
);

app.use(express.json());

// MongoDB Connection
const client = new MongoClient(process.env.MONGODB_URL);

const db = client.db("evints-menesment");

const eventsCollection = db.collection("events");
const eventJoinsCollection = db.collection("eventJoins");

// Connect MongoDB
async function connectToMongoDB() {
  try {
    await client.connect();

    console.log("You successfully connected to MongoDB!");

    // Prevent duplicate event joins
    await eventJoinsCollection.createIndex(
      { eventId: 1, userId: 1 },
      { unique: true }
    );

  } catch (error) {
    console.error("MongoDB connection failed:", error);
    throw error;
  }
}

// =====================================
// Better Auth User Verification
// =====================================

async function verifyUser(req, res, next) {
  try {
    const cookie = req.headers.cookie;

    if (!cookie) {
      return res.status(401).send({
        message: "Please login first",
      });
    }

    const response = await fetch(
      `${process.env.FRONTEND_URL || "http://localhost:3000"}/api/auth/get-session`,
      {
        method: "GET",
        headers: {
          cookie: cookie,
        },
      }
    );

    if (!response.ok) {
      return res.status(401).send({
        message: "Unauthorized. Please login again.",
      });
    }

    const sessionData = await response.json();

    if (!sessionData?.user?.id) {
      return res.status(401).send({
        message: "Please login first",
      });
    }

    req.user = sessionData.user;

    next();

  } catch (error) {
    console.error("Authentication Error:", error);

    res.status(500).send({
      message: "Authentication verification failed",
    });
  }
}

// =====================================
// Home Route
// =====================================

app.get("/", (req, res) => {
  res.send("hello kamrul");
});

// =====================================
// Create Event
// =====================================

app.post("/create-event", async (req, res) => {
  try {
    const eventData = req.body;

    const result = await eventsCollection.insertOne({
      ...eventData,
      createdAt: new Date(),
    });

    res.status(201).send({
      message: "Event created successfully",
      insertedId: result.insertedId,
    });

  } catch (error) {
    console.error("Create Event Error:", error);

    res.status(500).send({
      message: "Failed to create event",
      error: error.message,
    });
  }
});

// =====================================
// All Upcoming Events
// =====================================

app.get("/all-upcoming-events", async (req, res) => {
  try {
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
    }).format(new Date());

    const result = await eventsCollection
      .find({
        eventDate: { $gte: today },
      })
      .sort({ eventDate: 1 })
      .toArray();

    res.send(result);

  } catch (error) {
    res.status(500).send({
      message: "Failed to fetch upcoming events",
      error: error.message,
    });
  }
});


 // =====================================
 // Joined Events
 // Login Required
 // =====================================

app.get("/joined-events", verifyUser, async (req, res) => {
  try {
    const userId = req.user.id;

    const result = await eventJoinsCollection.aggregate([
      {
        $match: {
          userId: userId,
        },
      },
      {
        $lookup: {
          from: "events",
          localField: "eventId",
          foreignField: "_id",
          as: "eventData",
        },
      },
      {
        $unwind: "$eventData",
      },
      {
        $replaceRoot: {
          newRoot: {
            $mergeObjects: [
              "$eventData",
              {
                joinId: "$_id",
                joinedAt: "$joinedAt",
              },
            ],
          },
        },
      },
      {
        $sort: {
          eventDate: 1,
        },
      },
    ]).toArray();

    res.send(result);

  } catch (error) {
    console.error("Joined Events Error:", error);

    res.status(500).send({
      message: "Failed to fetch joined events",
    });
  }
});




// =====================================
// Homepage Upcoming Events (6 Events)
// =====================================

app.get("/upcoming-events", async (req, res) => {
  try {
    const today = new Date().toISOString().split("T")[0];

    const result = await eventsCollection
      .find({
        eventDate: { $gte: today },
      })
      .sort({ eventDate: 1 })
      .limit(6)
      .toArray();

    res.send(result);
  } catch (error) {
    console.error("UPCOMING EVENTS ERROR:", error);

    res.status(500).send({
      message: "Something went wrong",
      error: error.message,
    });
  }
});

// =====================================
// Public Event Details
// No Login Required
// =====================================

app.get("/events/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    const event = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!event) {
      return res.status(404).send({
        message: "Event not found",
      });
    }

    res.send(event);

  } catch (error) {
    console.error("Event Details Error:", error);

    res.status(500).send({
      message: "Failed to fetch event details",
    });
  }
});

// =====================================
// Join Event
// Login Required
// =====================================

app.post("/events/:id/join", verifyUser, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    // Find Event
    const event = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!event) {
      return res.status(404).send({
        message: "Event not found",
      });
    }

    // Check Event Date
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Dhaka",
    }).format(new Date());

    if (!event.eventDate || event.eventDate < today) {
      return res.status(400).send({
        message: "This event is no longer available",
      });
    }

    // Logged In User
    const user = req.user;

    // Join Data
    const joinData = {
      eventId: new ObjectId(id),
      userId: user.id,
      userName: user.name || "",
      userEmail: user.email || "",

      event: {
        title: event.title,
        eventType: event.eventType,
        eventDate: event.eventDate,
        location: event.location,
      },

      joinedAt: new Date(),
    };

    const result = await eventJoinsCollection.insertOne(joinData);

    res.status(201).send({
      success: true,
      message: "Successfully joined the event",
      insertedId: result.insertedId,
    });

  } catch (error) {

    // Duplicate Join Check
    if (error.code === 11000) {
      return res.status(409).send({
        success: false,
        message: "You have already joined this event",
      });
    }

    console.error("Join Event Error:", error);

    res.status(500).send({
      success: false,
      message: "Failed to join event",
    });
  }
});

// =====================================
// Manage All Events
// =====================================

app.get("/manage-events", async (req, res) => {
  try {
    const result = await eventsCollection
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    res.send(result);

  } catch (error) {
    res.status(500).send({
      message: "Failed to fetch events",
      error: error.message,
    });
  }
});

// =====================================
// Manage Event Details
// =====================================

app.get("/manage-events/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    const event = await eventsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!event) {
      return res.status(404).send({
        message: "Event not found",
      });
    }

    res.send(event);

  } catch (error) {
    res.status(500).send({
      message: "Something went wrong",
    });
  }
});

// =====================================
// Update Event
// =====================================

app.patch("/manage-events/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    const result = await eventsCollection.updateOne(
      { _id: new ObjectId(id) },
      {
        $set: req.body,
      }
    );

    res.send(result);

  } catch (error) {
    console.error("Update Error:", error);

    res.status(500).send({
      message: "Update failed",
    });
  }
});

// =====================================
// Delete Event
// =====================================

app.delete("/manage-events/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        message: "Invalid event ID",
      });
    }

    const result = await eventsCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).send({
        message: "Event not found",
      });
    }

    // Remove associated Join Data
    await eventJoinsCollection.deleteMany({
      eventId: new ObjectId(id),
    });

    res.send({
      message: "Event deleted successfully",
    });

  } catch (error) {
    res.status(500).send({
      message: "Failed to delete event",
      error: error.message,
    });
  }
});

app.get("/completed-events", async (req, res) => {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date());

  const result = await eventsCollection
    .find({ eventDate: { $lt: today } })
    .sort({ eventDate: -1 })
    .limit(6)
    .toArray();

  res.send(result);
});

// =====================================
// Start Server
// =====================================

async function startServer() {
  try {
    await connectToMongoDB();

    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });

  } catch (error) {
    console.error("Server failed to start:", error);
    process.exit(1);
  }
}

startServer();
