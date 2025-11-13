from flask import Flask, render_template, jsonify, request
from flask_socketio import SocketIO, emit, join_room, leave_room
import os
import json
import csv
from datetime import datetime, timedelta
import threading
import time

app = Flask(__name__)
app.config['SECRET_KEY'] = 'your-secret-key-here'
# Initialize SocketIO with Citrix ADC-compatible settings (from old working version)
socketio = SocketIO(
    app, 
    cors_allowed_origins="*",
    # Docker/Citrix ADC-optimized WebSocket configuration
    async_mode='threading',
    # Enable WebSocket transport with proper headers
    transports=['websocket', 'polling'],
    # Increase timeout for Docker/Citrix ADC networking
    ping_timeout=60,
    ping_interval=25,
    # Enable WebSocket upgrade handling
    allow_upgrades=True,
    # Better error handling for Docker
    logger=True,
    engineio_logger=True
)

# Booking data file path
BOOKINGS_FILE = os.path.join('data', 'bookings.json')

def load_bookings():
    """Load bookings from JSON file"""
    try:
        if os.path.exists(BOOKINGS_FILE):
            with open(BOOKINGS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        else:
            return {"bookings": []}
    except Exception as e:
        print(f"Error loading bookings: {e}")
        return {"bookings": []}

def save_bookings(bookings_data):
    """Save bookings to JSON file"""
    try:
        # Ensure data directory exists
        os.makedirs(os.path.dirname(BOOKINGS_FILE), exist_ok=True)
        
        with open(BOOKINGS_FILE, 'w', encoding='utf-8') as f:
            json.dump(bookings_data, f, indent=2, ensure_ascii=False)
        return True
    except Exception as e:
        print(f"Error saving bookings: {e}")
        return False

def get_server_timestamp():
    """Get current server timestamp in human-readable format"""
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def housekeep_bookings():
    """Remove old bookings (yesterday and older) from bookings.json"""
    try:
        bookings_data = load_bookings()
        original_count = len(bookings_data.get('bookings', []))
        
        if original_count == 0:
            return
        
        # Calculate yesterday's date (YYYY-MM-DD format)
        yesterday = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        
        # Filter out bookings with slot_date <= yesterday
        bookings_data['bookings'] = [
            booking for booking in bookings_data['bookings']
            if booking.get('slot_date', '') > yesterday
        ]
        
        removed_count = original_count - len(bookings_data['bookings'])
        
        if removed_count > 0:
            if save_bookings(bookings_data):
                print(f"🧹 Housekeeping: Removed {removed_count} old booking(s) (slot_date <= {yesterday})")
                print(f"📊 Remaining bookings: {len(bookings_data['bookings'])}")
            else:
                print(f"❌ Housekeeping: Failed to save bookings after cleanup")
        else:
            print(f"✅ Housekeeping: No old bookings to remove (all bookings are from today or future)")
            
    except Exception as e:
        print(f"❌ Error during housekeeping: {e}")

def log_booking_activity(booking, status):
    """Log booking activity to CSV file based on booking date"""
    try:
        # Extract date from booking
        slot_date = booking.get('slot_date', '')
        
        # Create CSV filename based on date
        csv_filename = f"bookings_{slot_date}.csv"
        csv_filepath = os.path.join('data', csv_filename)
        
        # CSV headers with new event datetime column
        headers = ['Event Timestamp', 'Date', 'Time', 'Booked By', 'Booking ID', 'Device ID', 'Booked At', 'Status']
        
        # Check if file exists
        file_exists = os.path.exists(csv_filepath)
        
        # Get current server timestamp for event
        event_timestamp = get_server_timestamp()
        
        # Write to CSV
        with open(csv_filepath, 'a', newline='', encoding='utf-8') as csvfile:
            writer = csv.writer(csvfile)
            
            # Write headers if new file
            if not file_exists:
                writer.writerow(headers)
            
            # Write booking record
            booking_id = booking.get('booking_id', 'N/A')
            display_name = booking.get('display_name', '')
            device_id = booking.get('device_id', '')
            slot_time = booking.get('slot_time', '')
            created_at = booking.get('created_at', '')
            
            writer.writerow([
                event_timestamp,  # New column: when this event occurred
                slot_date,
                slot_time,
                display_name,
                booking_id,
                device_id,
                created_at,
                status
            ])
        
        print(f"✅ Logged {status} activity to {csv_filepath}")
    except Exception as e:
        print(f"❌ Error logging booking activity: {e}")

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/names')
def get_names():
    """API endpoint to get list of names for type-ahead"""
    try:
        names_file = os.path.join('data', 'display_name.txt')
        if os.path.exists(names_file):
            with open(names_file, 'r', encoding='utf-8') as f:
                names = [line.strip() for line in f if line.strip()]
            return jsonify({'success': True, 'names': names})
        else:
            return jsonify({'success': False, 'message': 'Names file not found'})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/current_time')
def get_current_time():
    """API endpoint to get current server time in minutes since midnight"""
    try:
        now = datetime.now()
        total_minutes = now.hour * 60 + now.minute
        iso_string = now.strftime('%Y-%m-%dT%H:%M:%S')
        date_string = now.strftime('%Y-%m-%d')
        
        return jsonify({
            'success': True,
            'time': {
                'total_minutes': total_minutes,
                'iso_string': iso_string,
                'date_string': date_string
            }
        })
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/bookings', methods=['GET'])
def get_bookings():
    """API endpoint to get all bookings"""
    try:
        bookings_data = load_bookings()
        return jsonify({'success': True, 'bookings': bookings_data['bookings']})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/completed-slots', methods=['GET'])
def get_completed_slots():
    """API endpoint to get list of timeslots with completed records for a given date"""
    try:
        date = request.args.get('date')
        if not date:
            return jsonify({'success': False, 'message': 'Date parameter is required'})
        
        # Create CSV filename based on date
        csv_filename = f"bookings_{date}.csv"
        csv_filepath = os.path.join('data', csv_filename)
        
        completed_slots = set()
        
        # Check if CSV file exists
        if os.path.exists(csv_filepath):
            with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    # Check if status is "Completed" (case-insensitive)
                    status = row.get('Status', '').strip()
                    if status.lower() == 'completed':
                        slot_time = row.get('Time', '').strip()
                        if slot_time:
                            completed_slots.add(slot_time)
        
        return jsonify({
            'success': True,
            'completed_slots': list(completed_slots)
        })
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/bookings', methods=['POST'])
def create_booking():
    """API endpoint to create a new booking"""
    try:
        data = request.get_json()
        
        # Validate required fields (excluding display_name which can be empty)
        required_fields = ['booking_id', 'slot_date', 'slot_time', 'device_id']
        for field in required_fields:
            if field not in data or not data[field]:
                return jsonify({'success': False, 'message': f'Missing required field: {field}'})
        
        # Ensure display_name exists (can be empty string)
        if 'display_name' not in data:
            data['display_name'] = ''
        
        # Load existing bookings
        bookings_data = load_bookings()
        
        # Check if slot is already booked
        for booking in bookings_data['bookings']:
            if (booking['slot_date'] == data['slot_date'] and 
                booking['slot_time'] == data['slot_time']):
                return jsonify({'success': False, 'message': 'This time slot is already booked'})
        
        # Create new booking with server timestamp
        new_booking = {
            'booking_id': data['booking_id'],
            'display_name': data['display_name'],
            'slot_date': data['slot_date'],
            'slot_time': data['slot_time'],
            'created_at': get_server_timestamp(),
            'device_id': data['device_id'],
            'kiosk_book': data.get('kiosk_book', 'False')  # Default to False if not provided
        }
        
        # Add to bookings
        bookings_data['bookings'].append(new_booking)
        
        # Save to file
        if save_bookings(bookings_data):
            # Log booking activity to CSV
            log_booking_activity(new_booking, 'Booked')
            
            # Broadcast booking update to all connected clients
            socketio.emit('booking_created', {
                'booking': new_booking,
                'slot_date': new_booking['slot_date'],
                'slot_time': new_booking['slot_time']
            }, room='booking_room')
            
            return jsonify({'success': True, 'booking': new_booking})
        else:
            return jsonify({'success': False, 'message': 'Failed to save booking'})
            
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/bookings/<booking_id>', methods=['DELETE'])
def delete_booking(booking_id):
    """API endpoint to delete a booking by ID"""
    try:
        bookings_data = load_bookings()
        
        # Find and remove booking
        deleted_booking = None
        original_count = len(bookings_data['bookings'])
        
        for booking in bookings_data['bookings']:
            if booking['booking_id'] == booking_id:
                deleted_booking = booking.copy()
                break
        
        bookings_data['bookings'] = [
            booking for booking in bookings_data['bookings'] 
            if booking['booking_id'] != booking_id
        ]
        
        if len(bookings_data['bookings']) < original_count:
            if save_bookings(bookings_data):
                # Determine status based on cancellation or completion
                # We'll need to pass this info from the frontend
                # For now, defaulting to 'Cancelled' - will be updated based on button clicked
                status = request.get_json().get('status', 'Cancelled') if request.is_json else 'Cancelled'
                
                # Log booking activity to CSV
                if deleted_booking:
                    log_booking_activity(deleted_booking, status)
                
                # Broadcast booking deletion to all connected clients
                socketio.emit('booking_deleted', {
                    'booking_id': booking_id
                }, room='booking_room')
                
                return jsonify({'success': True, 'message': 'Booking deleted successfully'})
            else:
                return jsonify({'success': False, 'message': 'Failed to save changes'})
        else:
            return jsonify({'success': False, 'message': 'Booking not found'})
            
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

# WebSocket event handlers
@socketio.on('connect')
def handle_connect():
    print(f'Client connected: {request.sid}')
    join_room('booking_room')
    emit('connected', {'message': 'Connected to booking room'})

@socketio.on('disconnect')
def handle_disconnect():
    print(f'Client disconnected: {request.sid}')
    leave_room('booking_room')

@socketio.on('join_booking_room')
def handle_join_booking_room():
    join_room('booking_room')
    emit('joined_booking_room', {'message': 'Joined booking room'})

@socketio.on('leave_booking_room')
def handle_leave_booking_room():
    leave_room('booking_room')
    emit('left_booking_room', {'message': 'Left booking room'})

def broadcast_time_update():
    """Broadcast current time to all connected clients"""
    now = datetime.now()
    time_data = {
        'hours': now.hour,
        'minutes': now.minute,
        'seconds': now.second,
        'total_minutes': now.hour * 60 + now.minute,
        'iso_string': now.isoformat(),
        'date_string': now.strftime('%Y-%m-%d')
    }
    socketio.emit('time_update', time_data)
    print(f"Broadcasted time update: {now.strftime('%H:%M:%S')}")

if __name__ == '__main__':
    # Run housekeeping on server startup
    print("🧹 Running housekeeping on startup...")
    housekeep_bookings()
    
    # Start time broadcast timer for real-time updates
    def time_broadcast_timer():
        """Broadcast time updates every 5 seconds"""
        while True:
            try:
                broadcast_time_update()
                time.sleep(5)  # Broadcast every 5 seconds
            except Exception as e:
                print(f"Error in time broadcast timer: {e}")
                time.sleep(5)
    
    # Start time broadcast in background thread
    timer_thread = threading.Thread(target=time_broadcast_timer, daemon=True)
    timer_thread.start()
    print("✅ Started time broadcast timer (every 5 seconds)")
    
    print("🚀 Starting TechCafe Booking - New Version (Updated: 2025-10-27)")
    print("📍 Running on: http://localhost:5000")
    print("🎨 Background: Red gradient (#dc2626 to #b91c1c)")
    print("🔌 WebSocket support enabled")
    socketio.run(app, host='0.0.0.0', port=5000, debug=True, allow_unsafe_werkzeug=True)
