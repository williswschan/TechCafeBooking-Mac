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

def get_access_token():
    """Get access token from environment variable"""
    return os.environ.get('ACCESS_TOKEN', '')

def validate_access_token(token):
    """Validate access token"""
    expected_token = get_access_token()
    if not expected_token:
        # If no token is set, allow access (backward compatibility)
        return True
    return token == expected_token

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

def log_booking_activity(booking, status, closure='', remark=''):
    """Log booking activity to CSV file based on booking date.
    If status is 'Completed' and closure is provided, check for existing Completed record
    without closure and update it instead of creating a new row.
    """
    try:
        # Extract date from booking
        slot_date = booking.get('slot_date', '')
        booking_id = booking.get('booking_id', 'N/A')
        
        # Create CSV filename based on date
        csv_filename = f"bookings_{slot_date}.csv"
        csv_filepath = os.path.join('data', csv_filename)
        
        # CSV headers with new event datetime column, closure, and remark
        headers = ['Event Timestamp', 'Date', 'Time', 'Booking ID', 'Device ID', 'Booked At', 'Status', 'Closure', 'Remark']
        
        # Check if file exists
        file_exists = os.path.exists(csv_filepath)
        
        # If status is Completed and closure is provided, check for existing record to update
        if status == 'Completed' and closure:
            if file_exists:
                # Read all rows
                rows = []
                found_existing = False
                
                with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                    reader = csv.DictReader(csvfile)
                    for row in reader:
                        # Check if this row matches: same Booking ID, Status is Completed, Closure is empty
                        if (row.get('Booking ID', '').strip() == booking_id and 
                            row.get('Status', '').strip().lower() == 'completed' and 
                            not row.get('Closure', '').strip()):
                            # Update this row with the closure value
                            row['Closure'] = closure
                            # Update Remark if provided
                            if remark:
                                row['Remark'] = remark
                            found_existing = True
                        rows.append(row)
                
                # If we found an existing record, rewrite the file with updated row
                if found_existing:
                    with open(csv_filepath, 'w', newline='', encoding='utf-8') as csvfile:
                        writer = csv.DictWriter(csvfile, fieldnames=headers)
                        writer.writeheader()
                        writer.writerows(rows)
                    print(f"✅ Updated existing Completed record with closure for booking {booking_id} in {csv_filepath}")
                    return
        
        # If no existing record to update, create a new row as usual
        # Get current server timestamp for event
        event_timestamp = get_server_timestamp()
        
        # Write to CSV
        with open(csv_filepath, 'a', newline='', encoding='utf-8') as csvfile:
            writer = csv.writer(csvfile)
            
            # Write headers if new file
            if not file_exists:
                writer.writerow(headers)
            
            # Write booking record
            device_id = booking.get('device_id', '')
            slot_time = booking.get('slot_time', '')
            created_at = booking.get('created_at', '')
            
            writer.writerow([
                event_timestamp,  # New column: when this event occurred
                slot_date,
                slot_time,
                booking_id,
                device_id,
                created_at,
                status,
                closure,  # Closure category
                remark  # Remark
            ])
        
        print(f"✅ Logged {status} activity to {csv_filepath}")
    except Exception as e:
        print(f"❌ Error logging booking activity: {e}")

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/support-categories')
def get_support_categories():
    """API endpoint to get list of support categories"""
    try:
        categories_file = os.path.join('data', 'support_categories.txt')
        if os.path.exists(categories_file):
            with open(categories_file, 'r', encoding='utf-8') as f:
                categories = [line.strip() for line in f if line.strip()]
            return jsonify({'success': True, 'categories': categories})
        else:
            return jsonify({'success': False, 'message': 'Support categories file not found'})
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

@app.route('/api/verify-admin-password', methods=['POST'])
def verify_admin_password():
    """API endpoint to verify admin password"""
    try:
        data = request.get_json()
        entered_password = data.get('password', '')
        
        # Get admin password from environment variable, default to empty string if not set
        admin_password = os.environ.get('ADMIN_PASSWORD', '')
        
        if entered_password == admin_password:
            return jsonify({'success': True, 'message': 'Password correct'})
        else:
            return jsonify({'success': False, 'message': 'Incorrect password'})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/verify-access-token', methods=['POST'])
def verify_access_token():
    """API endpoint to verify access token"""
    try:
        data = request.get_json()
        token = data.get('token', '')
        
        if validate_access_token(token):
            return jsonify({'success': True, 'message': 'Token valid'})
        else:
            return jsonify({'success': False, 'message': 'Invalid token'})
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/check-past-slot', methods=['GET'])
def check_past_slot():
    """API endpoint to check past slot status from CSV.
    Returns:
    - has_completed: True if slot has "Completed" status in CSV (should show "Booked")
    - needs_dot: True if slot has booking but no "Completed" status (should show dot indicator)
    Works for any date (today or past dates).
    """
    try:
        date = request.args.get('date')
        time = request.args.get('time')
        
        if not date or not time:
            return jsonify({'success': False, 'message': 'Date and time parameters are required'})
        
        # Create CSV filename based on date
        csv_filename = f"bookings_{date}.csv"
        csv_filepath = os.path.join('data', csv_filename)
        
        # Check if CSV file exists
        has_completed = False
        if os.path.exists(csv_filepath):
            with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    row_date = row.get('Date', '').strip()
                    row_time = row.get('Time', '').strip()
                    row_status = row.get('Status', '').strip()
                    
                    if row_date == date and row_time == time and row_status.lower() == 'completed':
                        has_completed = True
                        break
        
        # Check if slot needs dot indicator (only for today's date)
        needs_dot = False
        now = datetime.now()
        current_date = now.strftime('%Y-%m-%d')
        current_time_minutes = now.hour * 60 + now.minute
        
        if date == current_date:
            # Parse slot time
            try:
                hours, minutes = map(int, time.split(':'))
                slot_time_minutes = hours * 60 + minutes
                slot_end_time = slot_time_minutes + 15  # 15-minute slots
            except ValueError:
                slot_end_time = 0
            
            # Check if slot time has passed
            if current_time_minutes >= slot_end_time:
                # Load bookings for this date
                bookings_data = load_bookings()
                bookings_for_date = [
                    b for b in bookings_data.get('bookings', [])
                    if b.get('slot_date') == date and b.get('slot_time') == time
                ]
                
                # If slot has a booking, check if it needs a dot
                if bookings_for_date:
                    # Get set of booking IDs that have "Completed" status in CSV
                    completed_booking_ids = set()
                    if os.path.exists(csv_filepath):
                        with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                            reader = csv.DictReader(csvfile)
                            for row in reader:
                                row_status = row.get('Status', '').strip()
                                booking_id = row.get('Booking ID', '').strip()
                                if row_status.lower() == 'completed' and booking_id:
                                    completed_booking_ids.add(booking_id)
                    
                    # Check if any booking is not completed
                    for booking in bookings_for_date:
                        booking_id = booking.get('booking_id', '')
                        if booking_id and booking_id not in completed_booking_ids:
                            needs_dot = True
                            break
        
        return jsonify({
            'success': True,
            'has_completed': has_completed,
            'needs_dot': needs_dot
        })
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)})

@app.route('/api/bookings', methods=['POST'])
def create_booking():
    """API endpoint to create a new booking"""
    # Check access token
    token = request.headers.get('X-Access-Token') or request.args.get('token', '')
    if not validate_access_token(token):
        return jsonify({'success': False, 'message': 'Access denied. Please scan QR code to book.'}), 403
    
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
    # Check access token
    token = request.headers.get('X-Access-Token') or request.args.get('token', '')
    if not validate_access_token(token):
        return jsonify({'success': False, 'message': 'Access denied. Please scan QR code.'}), 403
    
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
                request_data = request.get_json() if request.is_json else {}
                status = request_data.get('status', 'Cancelled')
                remark = request_data.get('remark', '')
                closure = request_data.get('closure', '')
                
                # Log booking activity to CSV
                if deleted_booking:
                    log_booking_activity(deleted_booking, status, closure, remark)
                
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
    print("📍 Running on: http://0.0.0.0:80")
    print("🎨 Background: Red gradient (#dc2626 to #b91c1c)")
    print("🔌 WebSocket support enabled")
    socketio.run(app, host='0.0.0.0', port=80, debug=True, allow_unsafe_werkzeug=True)
