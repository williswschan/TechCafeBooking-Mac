from flask import Flask, render_template, jsonify, request, send_file
from flask_socketio import SocketIO, emit, join_room, leave_room
import os
import json
import csv
import math
from datetime import datetime, timedelta
import threading
import time
import zipfile
import io
import tempfile
from werkzeug.utils import secure_filename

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
        
        # Read CSV file once and extract both has_completed and completed_booking_ids
        has_completed = False
        completed_booking_ids = set()
        
        if os.path.exists(csv_filepath):
            with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                reader = csv.DictReader(csvfile)
                for row in reader:
                    row_date = row.get('Date', '').strip()
                    row_time = row.get('Time', '').strip()
                    row_status = row.get('Status', '').strip()
                    booking_id = row.get('Booking ID', '').strip()
                    
                    # Check for "Completed" status for this specific slot
                    if row_date == date and row_time == time and row_status.lower() == 'completed':
                        has_completed = True
                    
                    # Collect all completed booking IDs for dot indicator check
                    if row_status.lower() == 'completed' and booking_id:
                        completed_booking_ids.add(booking_id)
        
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
                
                # Check if any booking is not completed
                if bookings_for_date:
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

@app.route('/api/export-csv/<date>', methods=['GET'])
def export_csv(date):
    """API endpoint to export CSV file for a specific date.
    Only accessible in admin mode (should be protected by frontend check).
    """
    try:
        # Create CSV filename based on date
        csv_filename = f"bookings_{date}.csv"
        csv_filepath = os.path.join('data', csv_filename)
        
        # Check if file exists
        if not os.path.exists(csv_filepath):
            return jsonify({'success': False, 'message': f'CSV file for {date} does not exist'}), 404
        
        # Return file as download
        return send_file(
            csv_filepath,
            mimetype='text/csv',
            as_attachment=True,
            download_name=csv_filename
        )
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

def generate_booking_report_html():
    """Generate HTML booking statistics report with real data"""
    try:
        data_dir = 'data'
        now = datetime.now()
        current_date = now.strftime('%Y-%m-%d')
        report_date = now.strftime('%B %d, %Y')
        
        # Initialize statistics
        total_bookings = 0
        completed_count = 0
        cancelled_count = 0
        active_today = 0
        time_slot_counts = {}
        daily_counts = {}
        recent_activities = []
        closure_category_counts_7days = {}  # Track closure categories for last 7 days
        
        # Time slots to track
        time_slots = ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00']
        for slot in time_slots:
            time_slot_counts[slot] = 0
        
        # Read all CSV files
        if os.path.exists(data_dir):
            for filename in os.listdir(data_dir):
                if filename.startswith('bookings_') and filename.endswith('.csv'):
                    csv_filepath = os.path.join(data_dir, filename)
                    try:
                        with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                            reader = csv.DictReader(csvfile)
                            for row in reader:
                                total_bookings += 1
                                status = row.get('Status', '').strip()
                                slot_date = row.get('Date', '').strip()
                                slot_time = row.get('Time', '').strip()
                                
                                # Count by status
                                if status.lower() == 'completed':
                                    completed_count += 1
                                elif status.lower() == 'cancelled':
                                    cancelled_count += 1
                                
                                # Count by time slot (all bookings)
                                # Group times by hour slot (e.g., "10:15" -> "10:00", "14:30" -> "14:00")
                                if slot_time:
                                    try:
                                        hour = int(slot_time.split(':')[0])
                                        hour_slot = f"{hour:02d}:00"
                                        if hour_slot in time_slot_counts:
                                            time_slot_counts[hour_slot] += 1
                                    except (ValueError, IndexError):
                                        pass
                                
                                # Count by date
                                if slot_date:
                                    if slot_date not in daily_counts:
                                        daily_counts[slot_date] = 0
                                    daily_counts[slot_date] += 1
                                
                                # Collect recent activities (last 20)
                                if len(recent_activities) < 20:
                                    recent_activities.append({
                                        'date': slot_date,
                                        'time': slot_time,
                                        'booking_id': row.get('Booking ID', '').strip(),
                                        'status': status,
                                        'closure': row.get('Closure', '').strip(),
                                        'booked_at': row.get('Booked At', '').strip()
                                    })
                    except Exception as e:
                        print(f"Error reading CSV file {filename}: {e}")
        
        # Get active bookings for today
        bookings_data = load_bookings()
        for booking in bookings_data.get('bookings', []):
            if booking.get('slot_date') == current_date:
                active_today += 1
        
        # Calculate completion rate
        completion_rate = 0
        if total_bookings > 0:
            completion_rate = round((completed_count / total_bookings) * 100)
        
        # Get last 7 days for daily chart
        last_7_days = []
        last_7_days_dates = []
        for i in range(6, -1, -1):
            date = (now - timedelta(days=i)).strftime('%Y-%m-%d')
            date_label = (now - timedelta(days=i)).strftime('%b %d')
            count = daily_counts.get(date, 0)
            last_7_days.append({'date': date, 'label': date_label, 'count': count})
            last_7_days_dates.append(date)
        
        # Count closure categories for last 7 days only
        if os.path.exists(data_dir):
            for filename in os.listdir(data_dir):
                if filename.startswith('bookings_') and filename.endswith('.csv'):
                    csv_filepath = os.path.join(data_dir, filename)
                    try:
                        with open(csv_filepath, 'r', encoding='utf-8') as csvfile:
                            reader = csv.DictReader(csvfile)
                            for row in reader:
                                slot_date = row.get('Date', '').strip()
                                status = row.get('Status', '').strip()
                                closure = row.get('Closure', '').strip()
                                
                                # Only count completed bookings with closure from last 7 days
                                if (slot_date in last_7_days_dates and 
                                    status.lower() == 'completed' and 
                                    closure):
                                    if closure not in closure_category_counts_7days:
                                        closure_category_counts_7days[closure] = 0
                                    closure_category_counts_7days[closure] += 1
                    except Exception as e:
                        print(f"Error reading CSV file {filename} for closure categories: {e}")
        
        # Find max values for chart scaling
        max_time_slot = max(time_slot_counts.values()) if time_slot_counts.values() else 1
        max_daily = max([d['count'] for d in last_7_days]) if last_7_days else 1
        
        # Sort recent activities by date/time (newest first)
        recent_activities.sort(key=lambda x: (x['date'], x['time']), reverse=True)
        recent_activities = recent_activities[:10]  # Keep only 10 most recent
        
        # Generate HTML
        html_template = f"""<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Tech Café Booking Statistics - Modern Dashboard</title>
    <style>
        * {{
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }}

        body {{
            font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
            background: linear-gradient(135deg, #f87171 0%, #dc2626 100%);
            padding: 20px;
            min-height: 100vh;
        }}

        .container {{
            max-width: 1400px;
            margin: 0 auto;
        }}

        .header {{
            background: white;
            padding: 30px;
            border-radius: 15px;
            box-shadow: 0 10px 30px rgba(0,0,0,0.2);
            margin-bottom: 30px;
            text-align: center;
        }}

        .header h1 {{
            color: #dc2626;
            font-size: 2.5em;
            margin-bottom: 10px;
        }}

        .header .subtitle {{
            color: #666;
            font-size: 1.1em;
        }}

        .stats-grid {{
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 20px;
            margin-bottom: 30px;
        }}

        .stat-card {{
            background: white;
            padding: 25px;
            border-radius: 15px;
            box-shadow: 0 5px 20px rgba(0,0,0,0.1);
            transition: transform 0.3s, box-shadow 0.3s;
        }}

        .stat-card:hover {{
            transform: translateY(-5px);
            box-shadow: 0 10px 30px rgba(0,0,0,0.2);
        }}

        .stat-card .icon {{
            font-size: 3em;
            margin-bottom: 15px;
        }}

        .stat-card .value {{
            font-size: 2.5em;
            font-weight: bold;
            color: #dc2626;
            margin-bottom: 5px;
        }}

        .stat-card .label {{
            color: #666;
            font-size: 1em;
            text-transform: uppercase;
            letter-spacing: 1px;
        }}

        .chart-section {{
            background: white;
            padding: 30px;
            border-radius: 15px;
            box-shadow: 0 5px 20px rgba(0,0,0,0.1);
            margin-bottom: 30px;
        }}

        .chart-section h2 {{
            color: #333;
            margin-bottom: 20px;
            font-size: 1.8em;
        }}

        .chart-container {{
            height: 300px;
            position: relative;
            margin-top: 20px;
        }}

        .bar-chart {{
            display: flex;
            align-items: flex-end;
            justify-content: space-around;
            height: 100%;
            padding: 20px 0;
        }}

        .bar {{
            background: linear-gradient(180deg, #f87171 0%, #dc2626 100%);
            width: 60px;
            border-radius: 8px 8px 0 0;
            position: relative;
            transition: all 0.3s;
            cursor: pointer;
        }}

        .bar:hover {{
            opacity: 0.8;
            transform: scaleY(1.05);
        }}

        .bar-label {{
            position: absolute;
            bottom: -25px;
            left: 50%;
            transform: translateX(-50%);
            font-size: 0.9em;
            color: #666;
            white-space: nowrap;
        }}

        .bar-value {{
            position: absolute;
            top: -25px;
            left: 50%;
            transform: translateX(-50%);
            font-weight: bold;
            color: #dc2626;
        }}

        /* Pie Chart Styles */
        .pie-chart-container {{
            display: flex;
            justify-content: center;
            align-items: flex-start;
            padding: 40px 40px 60px 40px;
            min-height: 400px;
            height: auto;
        }}

        .pie-chart {{
            position: relative;
            width: 300px;
            height: 300px;
            aspect-ratio: 1 / 1;
            flex-shrink: 0;
        }}

        .pie-chart svg {{
            width: 100%;
            height: 100%;
            transform: rotate(-90deg);
        }}

        .pie-segment {{
            cursor: pointer;
            transition: opacity 0.3s;
        }}

        .pie-segment:hover {{
            opacity: 0.8;
        }}

        .pie-legend {{
            margin-left: 40px;
            margin-top: 20px;
            display: flex;
            flex-direction: column;
            gap: 15px;
        }}

        .pie-legend-item {{
            display: flex;
            align-items: center;
            gap: 10px;
        }}

        .pie-legend-color {{
            width: 20px;
            height: 20px;
            border-radius: 4px;
            flex-shrink: 0;
        }}

        .pie-legend-label {{
            font-size: 0.95em;
            color: #333;
        }}

        .pie-legend-value {{
            margin-left: auto;
            font-weight: bold;
            color: #dc2626;
        }}

        .table-section {{
            background: white;
            padding: 30px;
            border-radius: 15px;
            box-shadow: 0 5px 20px rgba(0,0,0,0.1);
            overflow-x: auto;
        }}

        .table-section h2 {{
            color: #333;
            margin-bottom: 20px;
            font-size: 1.8em;
        }}

        table {{
            width: 100%;
            border-collapse: collapse;
        }}

        th {{
            background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);
            color: white;
            padding: 15px;
            text-align: left;
            font-weight: 600;
        }}

        td {{
            padding: 12px 15px;
            border-bottom: 1px solid #eee;
        }}

        tr:hover {{
            background: #f8f9ff;
        }}

        .badge {{
            display: inline-block;
            padding: 5px 12px;
            border-radius: 20px;
            font-size: 0.85em;
            font-weight: 600;
        }}

        .badge-booked {{
            background: #e3f2fd;
            color: #1976d2;
        }}

        .badge-completed {{
            background: #e8f5e9;
            color: #388e3c;
        }}

        .badge-cancelled {{
            background: #ffebee;
            color: #d32f2f;
        }}

        .footer {{
            text-align: center;
            color: white;
            margin-top: 30px;
            padding: 20px;
        }}
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>📊 Tech Café Booking Statistics</h1>
            <div class="subtitle">Report Generated: {report_date}</div>
        </div>

        <div class="stats-grid">
            <div class="stat-card">
                <div class="icon">📅</div>
                <div class="value">{total_bookings}</div>
                <div class="label">Total Bookings</div>
            </div>
            <div class="stat-card">
                <div class="icon">✅</div>
                <div class="value">{completed_count}</div>
                <div class="label">Completed</div>
            </div>
            <div class="stat-card">
                <div class="icon">⏰</div>
                <div class="value">{active_today}</div>
                <div class="label">Active Today</div>
            </div>
            <div class="stat-card">
                <div class="icon">📈</div>
                <div class="value">{completion_rate}%</div>
                <div class="label">Completion Rate</div>
            </div>
        </div>

        <div class="chart-section">
            <h2>📊 Bookings by Time Slot</h2>
            <div class="chart-container">
                <div class="bar-chart">
"""
        
        # Add time slot bars
        for slot in time_slots:
            count = time_slot_counts.get(slot, 0)
            height_percent = (count / max_time_slot * 90) if max_time_slot > 0 else 0
            html_template += f"""
                    <div class="bar" style="height: {height_percent}%;">
                        <span class="bar-value">{count}</span>
                        <span class="bar-label">{slot}</span>
                    </div>
"""
        
        html_template += """
                </div>
            </div>
        </div>

        <div class="chart-section">
            <h2>📅 Bookings by Date (Last 7 Days)</h2>
            <div class="chart-container">
                <div class="bar-chart">
"""
        
        # Add daily bars
        for day in last_7_days:
            height_percent = (day['count'] / max_daily * 90) if max_daily > 0 else 0
            html_template += f"""
                    <div class="bar" style="height: {height_percent}%;">
                        <span class="bar-value">{day['count']}</span>
                        <span class="bar-label">{day['label']}</span>
                    </div>
"""
        
        html_template += """
                </div>
            </div>
        </div>

        <div class="chart-section">
            <h2>📊 Closure Categories (Last 7 Days)</h2>
            <div class="chart-container">
                <div class="pie-chart-container">
"""
        
        # Sort closure categories by count (descending)
        sorted_categories_7days = sorted(closure_category_counts_7days.items(), key=lambda x: x[1], reverse=True)
        total_with_closure_7days = sum([c[1] for c in sorted_categories_7days])
        
        # Diverse color palette for pie chart
        color_palette = [
            '#dc2626', '#2563eb', '#059669', '#d97706',
            '#7c3aed', '#db2777', '#0891b2', '#ca8a04',
            '#be123c', '#1e40af', '#047857', '#b45309',
            '#6b21a8', '#be185d', '#0e7490', '#a16207',
            '#991b1b', '#1e3a8a', '#065f46', '#92400e'
        ]
        
        if sorted_categories_7days and total_with_closure_7days > 0:
            # Generate pie chart
            html_template += """
                    <div class="pie-chart">
                        <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
"""
            
            # Calculate pie segments
            current_angle = -90  # Start at top
            radius = 40
            center_x = 50
            center_y = 50
            
            for i, (category, count) in enumerate(sorted_categories_7days):
                percentage = (count / total_with_closure_7days) * 100
                angle = (percentage / 100) * 360
                
                # Calculate arc path
                start_angle = current_angle
                end_angle = current_angle + angle
                
                # Convert angles to radians
                start_rad = math.radians(start_angle)
                end_rad = math.radians(end_angle)
                
                # Calculate start and end points
                x1 = center_x + radius * math.cos(start_rad)
                y1 = center_y + radius * math.sin(start_rad)
                x2 = center_x + radius * math.cos(end_rad)
                y2 = center_y + radius * math.sin(end_rad)
                
                # Large arc flag (1 if angle > 180, 0 otherwise)
                large_arc = 1 if angle > 180 else 0
                
                # Create path
                path_d = f"M {center_x} {center_y} L {x1} {y1} A {radius} {radius} 0 {large_arc} 1 {x2} {y2} Z"
                
                color = color_palette[i % len(color_palette)]
                
                html_template += f"""
                            <path d="{path_d}" 
                                  fill="{color}" 
                                  class="pie-segment" 
                                  data-category="{category}"
                                  data-count="{count}"
                                  data-percentage="{percentage:.1f}"/>
"""
                
                current_angle = end_angle
            
            html_template += """
                        </svg>
                    </div>
                    <div class="pie-legend">
"""
            
            # Add legend
            for i, (category, count) in enumerate(sorted_categories_7days):
                percentage = round((count / total_with_closure_7days * 100), 1) if total_with_closure_7days > 0 else 0
                color = color_palette[i % len(color_palette)]
                # Truncate long category names
                display_name = category[:30] + '...' if len(category) > 30 else category
                
                html_template += f"""
                        <div class="pie-legend-item">
                            <div class="pie-legend-color" style="background: {color};"></div>
                            <div class="pie-legend-label" title="{category}">{display_name}</div>
                            <div class="pie-legend-value">{count} ({percentage}%)</div>
                        </div>
"""
            
            html_template += """
                    </div>
"""
        else:
            html_template += """
                    <div style="text-align: center; color: #999; padding: 50px; width: 100%;">
                        No closure categories recorded in the last 7 days
                    </div>
"""
        
        html_template += """
                </div>
            </div>
        </div>

        <div class="table-section">
            <h2>📋 Recent Booking Activity</h2>
            <table>
                <thead>
                    <tr>
                        <th>Date</th>
                        <th>Time</th>
                        <th>Booking ID</th>
                        <th>Status</th>
                        <th>Closure</th>
                        <th>Booked At</th>
                    </tr>
                </thead>
                <tbody>
"""
        
        # Add recent activities
        if recent_activities:
            for activity in recent_activities:
                status_lower = activity['status'].lower()
                badge_class = 'badge-booked' if status_lower == 'booked' else ('badge-completed' if status_lower == 'completed' else 'badge-cancelled')
                closure = activity['closure'] if activity['closure'] else '-'
                html_template += f"""
                    <tr>
                        <td>{activity['date']}</td>
                        <td>{activity['time']}</td>
                        <td>{activity['booking_id']}</td>
                        <td><span class="badge {badge_class}">{activity['status']}</span></td>
                        <td>{closure}</td>
                        <td>{activity['booked_at']}</td>
                    </tr>
"""
        else:
            html_template += """
                    <tr>
                        <td colspan="6" style="text-align: center; color: #999;">No recent activity</td>
                    </tr>
"""
        
        html_template += """
                </tbody>
            </table>
        </div>

        <div class="footer">
            <p>Tech Café Booking Portal - Statistics Report</p>
        </div>
    </div>
</body>
</html>
"""
        
        return html_template
    except Exception as e:
        print(f"Error generating booking report: {e}")
        return f"<html><body><h1>Error generating report: {str(e)}</h1></body></html>"

@app.route('/api/export-all', methods=['GET'])
def export_all():
    """API endpoint to export all CSV files, bookings.json, and booking report as a ZIP file.
    Only accessible in admin mode (should be protected by frontend check).
    """
    try:
        data_dir = 'data'
        
        # Create a temporary ZIP file in memory
        zip_buffer = io.BytesIO()
        
        with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zip_file:
            # Add all CSV files from data directory
            csv_count = 0
            if os.path.exists(data_dir):
                for filename in os.listdir(data_dir):
                    if filename.startswith('bookings_') and filename.endswith('.csv'):
                        filepath = os.path.join(data_dir, filename)
                        zip_file.write(filepath, filename)
                        csv_count += 1
            
            # Add bookings.json if it exists
            bookings_filepath = os.path.join(data_dir, 'bookings.json')
            if os.path.exists(bookings_filepath):
                zip_file.write(bookings_filepath, 'bookings.json')
            
            # Generate and add booking report HTML
            report_html = generate_booking_report_html()
            zip_file.writestr('booking_statistics_report.html', report_html.encode('utf-8'))
        
        # Generate filename with timestamp
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        zip_filename = f'techcafe_export_{timestamp}.zip'
        
        # Reset buffer position to beginning
        zip_buffer.seek(0)
        
        # Return ZIP file as download
        return send_file(
            zip_buffer,
            mimetype='application/zip',
            as_attachment=True,
            download_name=zip_filename
        )
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

@app.route('/api/import-all', methods=['POST'])
def import_all():
    """API endpoint to import a ZIP file and replace all corresponding files.
    Only accessible in admin mode (should be protected by frontend check).
    Validates ZIP structure before replacing files.
    """
    try:
        # Check if file was uploaded
        if 'file' not in request.files:
            return jsonify({'success': False, 'message': 'No file provided'}), 400
        
        file = request.files['file']
        
        # Check if file was selected
        if file.filename == '':
            return jsonify({'success': False, 'message': 'No file selected'}), 400
        
        # Check if file is a ZIP
        if not file.filename.endswith('.zip'):
            return jsonify({'success': False, 'message': 'File must be a ZIP file'}), 400
        
        # Read ZIP file into memory
        zip_data = file.read()
        zip_buffer = io.BytesIO(zip_data)
        
        # Validate ZIP structure
        try:
            with zipfile.ZipFile(zip_buffer, 'r') as zip_file:
                file_list = zip_file.namelist()
                
                # Check for required files (at least bookings.json or CSV files)
                has_bookings_json = 'bookings.json' in file_list
                has_csv_files = any(f.startswith('bookings_') and f.endswith('.csv') for f in file_list)
                
                if not has_bookings_json and not has_csv_files:
                    return jsonify({
                        'success': False, 
                        'message': 'ZIP file must contain at least bookings.json or CSV files'
                    }), 400
                
                # Validate CSV file format if present
                for filename in file_list:
                    if filename.startswith('bookings_') and filename.endswith('.csv'):
                        try:
                            # Read and validate CSV structure
                            csv_content = zip_file.read(filename).decode('utf-8')
                            csv_reader = csv.reader(io.StringIO(csv_content))
                            headers = next(csv_reader, None)
                            
                            # Check for required CSV headers
                            required_headers = ['Event Timestamp', 'Date', 'Time', 'Booking ID', 'Device ID', 'Booked At', 'Status', 'Closure', 'Remark']
                            if headers and not all(h in headers for h in required_headers):
                                return jsonify({
                                    'success': False,
                                    'message': f'Invalid CSV format in {filename}. Missing required headers.'
                                }), 400
                        except Exception as e:
                            return jsonify({
                                'success': False,
                                'message': f'Error validating CSV file {filename}: {str(e)}'
                            }), 400
                
                # Validate bookings.json format if present
                if has_bookings_json:
                    try:
                        json_content = zip_file.read('bookings.json').decode('utf-8')
                        bookings_data = json.loads(json_content)
                        
                        # Check if it has the expected structure
                        if not isinstance(bookings_data, dict) or 'bookings' not in bookings_data:
                            return jsonify({
                                'success': False,
                                'message': 'Invalid bookings.json format. Expected object with "bookings" array.'
                            }), 400
                    except json.JSONDecodeError:
                        return jsonify({
                            'success': False,
                            'message': 'Invalid JSON format in bookings.json'
                        }), 400
                    except Exception as e:
                        return jsonify({
                            'success': False,
                            'message': f'Error validating bookings.json: {str(e)}'
                        }), 400
                
                # If validation passes, extract and replace files
                data_dir = 'data'
                os.makedirs(data_dir, exist_ok=True)
                
                # Extract all files to data directory
                zip_buffer.seek(0)  # Reset buffer position
                with zipfile.ZipFile(zip_buffer, 'r') as zip_file:
                    # Only extract CSV and JSON files. Ignore HTML files (like booking_statistics_report.html)
                    # as they are generated reports and should not be imported/restored.
                    for filename in zip_file.namelist():
                        # Skip HTML files
                        if filename.endswith('.html'):
                            continue
                        
                        # Only extract CSV files and bookings.json
                        if (filename.startswith('bookings_') and filename.endswith('.csv')) or filename == 'bookings.json':
                            # Secure the filename to prevent directory traversal
                            safe_filename = secure_filename(os.path.basename(filename))
                            if safe_filename:
                                filepath = os.path.join(data_dir, safe_filename)
                                # Extract file
                                with zip_file.open(filename) as source:
                                    with open(filepath, 'wb') as target:
                                        target.write(source.read())
                
                return jsonify({
                    'success': True,
                    'message': 'Files imported successfully',
                    'files_imported': len([f for f in file_list if (f.startswith('bookings_') and f.endswith('.csv')) or f == 'bookings.json'])
                })
        
        except zipfile.BadZipFile:
            return jsonify({'success': False, 'message': 'Invalid or corrupted ZIP file'}), 400
        except Exception as e:
            return jsonify({'success': False, 'message': f'Error processing ZIP file: {str(e)}'}), 500
            
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500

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
