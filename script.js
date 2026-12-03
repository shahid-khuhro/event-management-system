// API endpoints
const API = {
    events: '/api/events',
    attendees: '/api/attendees',
    stats: '/api/stats'
};

// Helper function to handle API responses with session check
async function fetchWithAuth(url, options = {}) {
    const response = await fetch(url, options);
    
    if (response.status === 401) {
        window.location.href = '/login.html';
        throw new Error('Session expired');
    }
    
    return response;
}

// Load events (with auth)
async function loadEvents() {
    try {
        const response = await fetchWithAuth('/api/events');
        const events = await response.json();
        displayEvents(events);
    } catch (error) {
        if (error.message !== 'Session expired') {
            console.error('Error loading events:', error);
        }
    }
}

// Load attendees (with auth)
async function loadAttendees() {
    try {
        const response = await fetchWithAuth('/api/attendees');
        const attendees = await response.json();
        displayAttendees(attendees);
    } catch (error) {
        if (error.message !== 'Session expired') {
            console.error('Error loading attendees:', error);
        }
    }
}

// Load statistics (with auth)
async function loadStats() {
    try {
        const response = await fetchWithAuth('/api/stats');
        const stats = await response.json();
        
        const totalEvents = stats.length || 0;
        const totalAttendees = stats.reduce?.((sum, event) => sum + (event.AttendeeCount || 0), 0) || 0;
        
        const totalEventsEl = document.getElementById('totalEvents');
        const totalAttendeesEl = document.getElementById('totalAttendees');
        
        if (totalEventsEl) totalEventsEl.textContent = totalEvents;
        if (totalAttendeesEl) totalAttendeesEl.textContent = totalAttendees;
    } catch (error) {
        if (error.message !== 'Session expired') {
            console.error('Error loading stats:', error);
        }
    }
}

// Display events in table
function displayEvents(events) {
    const tbody = document.getElementById('eventsTableBody');
    if (!tbody) return;
    
    if (events.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="loading">No events found</td></tr>';
        return;
    }
    
    tbody.innerHTML = events.map(event => `
        <tr>
            <td>${event.EventID}</td>
            <td>${escapeHtml(event.Title)}</td>
            <td>${formatDate(event.Date)}</td>
            <td>${escapeHtml(event.Location)}</td>
            <td>${escapeHtml(event.Organizer)}</td>
            <td><button class="delete-btn" onclick="viewEventAttendees(${event.EventID})">View Attendees</button></td>
        </tr>
    `).join('');
}

// Display attendees in table
function displayAttendees(attendees) {
    const tbody = document.getElementById('attendeesTableBody');
    if (!tbody) return;
    
    if (attendees.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="loading">No attendees found</td></tr>';
        return;
    }
    
    tbody.innerHTML = attendees.map(attendee => `
        <tr>
            <td>${attendee.AttendeeID}</td>
            <td>${escapeHtml(attendee.Name)}</td>
            <td>${escapeHtml(attendee.Email)}</td>
            <td>${attendee.Phone}</td>
            <td>${attendee.EventID}</td>
            <td><button class="delete-btn" onclick="deleteAttendee(${attendee.AttendeeID})">Delete</button></td>
        </tr>
    `).join('');
}

// Add new event
async function addEvent(e) {
    e.preventDefault();
    
    const eventData = {
        title: document.getElementById('eventTitle').value,
        date: document.getElementById('eventDate').value,
        location: document.getElementById('eventLocation').value,
        organizer: document.getElementById('eventOrganizer').value
    };
    
    try {
        const response = await fetchWithAuth('/api/events', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(eventData)
        });
        
        if (response.ok) {
            showSuccess('Event added successfully!');
            closeModal('addEventModal');
            document.getElementById('addEventForm').reset();
            refreshData();
        } else {
            const error = await response.json();
            showError(error.error || 'Failed to add event');
        }
    } catch (error) {
        showError('Error adding event');
    }
}

// Delete event
async function deleteEvent(eventId) {
    if (confirm('Are you sure you want to delete this event? This will also delete all associated attendees.')) {
        try {
            const response = await fetchWithAuth(`${API.events}/${eventId}`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                showSuccess('Event deleted successfully!');
                refreshData();
            } else {
                showError('Failed to delete event');
            }
        } catch (error) {
            showError('Error deleting event');
        }
    }
}

// Add attendee
async function addAttendee(e) {
    e.preventDefault();
    
    const attendeeData = {
        name: document.getElementById('attendeeName').value,
        email: document.getElementById('attendeeEmail').value,
        phone: document.getElementById('attendeePhone').value,
        eventId: document.getElementById('attendeeEventId').value
    };
    
    try {
        const response = await fetchWithAuth('/api/attendees', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(attendeeData)
        });
        
        if (response.ok) {
            showSuccess('Attendee added successfully!');
            closeModal('addAttendeeModal');
            document.getElementById('addAttendeeForm').reset();
            refreshData();
        } else {
            const error = await response.json();
            showError(error.error || 'Failed to add attendee');
        }
    } catch (error) {
        showError('Error adding attendee');
    }
}

// Delete attendee
async function deleteAttendee(attendeeId) {
    if (confirm('Are you sure you want to delete this attendee?')) {
        try {
            const response = await fetchWithAuth(`${API.attendees}/${attendeeId}`, {
                method: 'DELETE'
            });
            
            if (response.ok) {
                showSuccess('Attendee deleted successfully!');
                refreshData();
            } else {
                showError('Failed to delete attendee');
            }
        } catch (error) {
            showError('Error deleting attendee');
        }
    }
}

// View attendees for specific event
async function viewEventAttendees(eventId) {
    try {
        const response = await fetchWithAuth(`${API.attendees}/event/${eventId}`);
        const attendees = await response.json();
        
        if (attendees.length === 0) {
            alert('No attendees registered for this event');
        } else {
            let message = `Attendees for Event #${eventId}:\n\n`;
            attendees.forEach(attendee => {
                message += `${attendee.Name} - ${attendee.Email} - ${attendee.Phone}\n`;
            });
            alert(message);
        }
    } catch (error) {
        showError('Error loading attendees');
    }
}

// Load events into dropdown for attendee form
async function loadEventsForDropdown() {
    try {
        const response = await fetchWithAuth('/api/events');
        const events = await response.json();
        const select = document.getElementById('attendeeEventId');
        if (!select) return;
        
        select.innerHTML = '<option value="">Select Event</option>' +
            events.map(event => `<option value="${event.EventID}">${event.Title} (${formatDate(event.Date)})</option>`).join('');
    } catch (error) {
        console.error('Error loading events for dropdown:', error);
    }
}

// Show modals
function showAddEventModal() {
    const modal = document.getElementById('addEventModal');
    if (modal) modal.style.display = 'block';
}

function showAddAttendeeModal() {
    loadEventsForDropdown();
    const modal = document.getElementById('addAttendeeModal');
    if (modal) modal.style.display = 'block';
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'none';
}

// Refresh all data
function refreshData() {
    loadEvents();
    loadAttendees();
    loadStats();
}

// Utility functions
function formatDate(dateString) {
    if (!dateString) return 'N/A';
    const options = { year: 'numeric', month: 'long', day: 'numeric' };
    return new Date(dateString).toLocaleDateString(undefined, options);
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showSuccess(message) {
    alert('✅ ' + message);
}

function showError(message) {
    alert('❌ ' + message);
}

// Close modal when clicking outside
window.onclick = function(event) {
    if (event.target.classList.contains('modal')) {
        event.target.style.display = 'none';
    }
}

// Only auto-load if we're on a page that has the tables AND user is logged in
// This runs AFTER checking session in the page's own script