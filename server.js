
const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const session = require('express-session');

const app = express();
const PORT = process.env.PORT || 3000;

// ============ REQUIRED ENVIRONMENT VARIABLES ============

const requiredEnv = [
    'DB_HOST',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
    'SESSION_SECRET'
];

for (const key of requiredEnv) {
    if (!process.env[key]) {
        throw new Error(`${key} environment variable is required`);
    }
}

// ============ MIDDLEWARE ============

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Trust Render HTTPS proxy
app.set('trust proxy', 1);

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax'
    }
}));

// ============ DATABASE CONNECTION ============

const caPath = path.join(
    __dirname,
    'certificates',
    'isrgrootx1.pem'
);

if (!fs.existsSync(caPath)) {
    throw new Error(`TiDB CA certificate not found: ${caPath}`);
}

const db = mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT || 4000),
    ssl: {
        ca: fs.readFileSync(caPath)
    }
});

db.connect((err) => {
    if (err) {
        console.error('Database connection failed:', err.message);
        process.exit(1);
    }

    console.log('Connected to TiDB successfully');
});

// ============ HEALTH CHECK ============

app.get('/api/health', (req, res) => {
    db.query('SELECT 1', (err) => {
        if (err) {
            return res.status(503).json({
                status: 'error',
                database: 'disconnected'
            });
        }

        res.json({
            status: 'ok',
            database: 'connected'
        });
    });
});

// ============ AUTHENTICATION MIDDLEWARE ============

function isAuthenticated(req, res, next) {
    if (req.session.user) {
        return next();
    }

    res.status(401).json({ error: 'Unauthorized' });
}

function isAdmin(req, res, next) {
    if (
        req.session.user &&
        req.session.user.role === 'admin'
    ) {
        return next();
    }

    res.status(403).json({
        error: 'Admin access required'
    });
}

// ============ USER REGISTRATION ============

app.post('/api/register', (req, res) => {
    const { username, email, password, phone } = req.body;

    if (!username || !email || !password) {
        return res.status(400).json({
            error: 'Username, email, and password are required'
        });
    }

    db.query(
        `INSERT INTO Users
        (Username, Email, Password, Phone)
        VALUES (?, ?, ?, ?)`,
        [username, email, password, phone || null],
        (err) => {
            if (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    return res.status(400).json({
                        error: 'Username or email already exists'
                    });
                }

                return res.status(500).json({
                    error: err.message
                });
            }

            res.json({
                message: 'Registration successful! Please login.'
            });
        }
    );
});

// ============ LOGIN ============

app.post('/api/login', (req, res) => {
    const { username, password, role } = req.body;

    if (!username || !password) {
        return res.status(400).json({
            error: 'Username and password are required'
        });
    }

    if (role === 'admin') {
        db.query(
            'SELECT * FROM Admins WHERE Username = ?',
            [username],
            (err, results) => {
                if (err) {
                    return res.status(500).json({
                        error: err.message
                    });
                }

                if (
                    results.length === 0 ||
                    password !== results[0].Password
                ) {
                    return res.status(401).json({
                        error: 'Invalid admin credentials'
                    });
                }

                const admin = results[0];

                req.session.user = {
                    id: admin.AdminID,
                    username: admin.Username,
                    email: admin.Email,
                    role: 'admin'
                };

                res.json({
                    message: 'Admin login successful',
                    user: req.session.user
                });
            }
        );
    } else {
        db.query(
            'SELECT * FROM Users WHERE Username = ?',
            [username],
            (err, results) => {
                if (err) {
                    return res.status(500).json({
                        error: err.message
                    });
                }

                if (
                    results.length === 0 ||
                    password !== results[0].Password
                ) {
                    return res.status(401).json({
                        error: 'Invalid username or password'
                    });
                }

                const user = results[0];

                req.session.user = {
                    id: user.UserID,
                    username: user.Username,
                    email: user.Email,
                    phone: user.Phone,
                    role: 'user'
                };

                res.json({
                    message: 'Login successful',
                    user: req.session.user
                });
            }
        );
    }
});

// ============ LOGOUT ============

app.post('/api/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({
                error: 'Could not log out'
            });
        }

        res.clearCookie('connect.sid');

        res.json({
            message: 'Logged out successfully'
        });
    });
});

// ============ CHECK SESSION ============

app.get('/api/check-session', (req, res) => {
    if (req.session.user) {
        return res.json({
            loggedIn: true,
            user: req.session.user
        });
    }

    res.json({ loggedIn: false });
});

// ============ EVENT ROUTES ============

// Get all events
app.get('/api/events', isAuthenticated, (req, res) => {
    const query = `
        SELECT
            e.*,
            COUNT(r.RegistrationID) AS attendeeCount
        FROM Events e
        LEFT JOIN User_Registrations r
            ON e.EventID = r.EventID
        GROUP BY e.EventID
        ORDER BY e.Date ASC
    `;

    db.query(query, (err, results) => {
        if (err) {
            return res.status(500).json({
                error: err.message
            });
        }

        res.json(results);
    });
});

// Add event
app.post('/api/events', isAdmin, (req, res) => {
    const { title, date, location, organizer } = req.body;

    if (!title || !date || !location || !organizer) {
        return res.status(400).json({
            error: 'All fields are required'
        });
    }

    db.query(
        `INSERT INTO Events
        (Title, Date, Location, Organizer)
        VALUES (?, ?, ?, ?)`,
        [title, date, location, organizer],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json({
                message: 'Event added successfully',
                eventId: result.insertId
            });
        }
    );
});

// Delete event
app.delete('/api/events/:id', isAdmin, (req, res) => {
    db.query(
        'DELETE FROM Events WHERE EventID = ?',
        [req.params.id],
        (err) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json({
                message: 'Event deleted successfully'
            });
        }
    );
});

// ============ EVENT REGISTRATION ============

// Register for event
app.post(
    '/api/register-for-event',
    isAuthenticated,
    (req, res) => {
        const { eventId } = req.body;
        const userId = req.session.user.id;

        if (req.session.user.role === 'admin') {
            return res.status(403).json({
                error: 'Admins cannot register for events'
            });
        }

        if (!eventId) {
            return res.status(400).json({
                error: 'Event ID is required'
            });
        }

        db.query(
            `INSERT INTO User_Registrations
            (UserID, EventID)
            VALUES (?, ?)`,
            [userId, eventId],
            (err) => {
                if (err) {
                    if (err.code === 'ER_DUP_ENTRY') {
                        return res.status(400).json({
                            error: 'Already registered for this event'
                        });
                    }

                    return res.status(500).json({
                        error: err.message
                    });
                }

                res.json({
                    message: 'Successfully registered for event!'
                });
            }
        );
    }
);

// Get registrations
app.get('/api/my-registrations', isAuthenticated, (req, res) => {
    if (req.session.user.role === 'admin') {
        const query = `
            SELECT
                r.*,
                e.Title AS EventTitle,
                e.Date,
                u.Username
            FROM User_Registrations r
            JOIN Events e ON r.EventID = e.EventID
            JOIN Users u ON r.UserID = u.UserID
            ORDER BY r.RegistrationDate DESC
        `;

        db.query(query, (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results);
        });
    } else {
        const userId = req.session.user.id;

        const query = `
            SELECT
                r.*,
                e.Title AS EventTitle,
                e.Date,
                e.Location
            FROM User_Registrations r
            JOIN Events e ON r.EventID = e.EventID
            WHERE r.UserID = ?
            ORDER BY r.RegistrationDate DESC
        `;

        db.query(query, [userId], (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results);
        });
    }
});

// Cancel registration
app.delete(
    '/api/cancel-registration/:registrationId',
    isAuthenticated,
    (req, res) => {
        const registrationId = req.params.registrationId;
        const userId = req.session.user.id;
        const userRole = req.session.user.role;

        let query;
        let params;

        if (userRole === 'admin') {
            query = `
                DELETE FROM User_Registrations
                WHERE RegistrationID = ?
            `;
            params = [registrationId];
        } else {
            query = `
                DELETE FROM User_Registrations
                WHERE RegistrationID = ? AND UserID = ?
            `;
            params = [registrationId, userId];
        }

        db.query(query, params, (err, result) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    error: 'Registration not found'
                });
            }

            res.json({
                message: 'Registration cancelled successfully'
            });
        });
    }
);

// ============ USER MANAGEMENT ============

// Get users
app.get('/api/users', isAdmin, (req, res) => {
    db.query(
        `SELECT UserID, Username, Email, Phone, CreatedAt
        FROM Users`,
        (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results);
        }
    );
});

// Get attendees
app.get('/api/attendees', isAdmin, (req, res) => {
    db.query(
        'SELECT * FROM Attendees',
        (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results);
        }
    );
});

// Add attendee
app.post('/api/attendees', isAdmin, (req, res) => {
    const { name, email, phone, eventId } = req.body;

    db.query(
        `INSERT INTO Attendees
        (Name, Email, Phone, EventID)
        VALUES (?, ?, ?, ?)`,
        [name, email, phone, eventId],
        (err) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json({
                message: 'Attendee added successfully'
            });
        }
    );
});

// Delete attendee
app.delete('/api/attendees/:id', isAdmin, (req, res) => {
    db.query(
        'DELETE FROM Attendees WHERE AttendeeID = ?',
        [req.params.id],
        (err) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json({
                message: 'Attendee deleted successfully'
            });
        }
    );
});

// ============ STATISTICS ============

app.get('/api/stats', isAuthenticated, (req, res) => {
    if (req.session.user.role === 'admin') {
        const query = `
            SELECT
                (SELECT COUNT(*) FROM Events) AS totalEvents,
                (SELECT COUNT(*) FROM Users) AS totalUsers,
                (SELECT COUNT(*) FROM User_Registrations)
                    AS totalRegistrations
        `;

        db.query(query, (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results[0]);
        });
    } else {
        const userId = req.session.user.id;

        const query = `
            SELECT
                (SELECT COUNT(*) FROM Events) AS totalEvents,
                (SELECT COUNT(*) FROM User_Registrations
                    WHERE UserID = ?) AS myRegistrations
        `;

        db.query(query, [userId], (err, results) => {
            if (err) {
                return res.status(500).json({
                    error: err.message
                });
            }

            res.json(results[0]);
        });
    }
});

// ============ START SERVER ============

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});
