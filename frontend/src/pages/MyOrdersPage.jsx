import React, { useEffect, useState } from 'react';
import DashboardNavbar from '../components/dashboard/DashboardNavbar';
import { Package, Clock, MapPin, Fuel, ArrowLeft, User, Phone } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../config/api';

function getCustomerOrderStatusInfo(order) {
    if (order.status === 'pending') {
        return {
            label: 'Waiting for seller confirmation',
            badgeClass: 'bg-yellow-100 text-yellow-700'
        };
    }
    if (order.status === 'rejected') {
        return {
            label: 'Order rejected by seller',
            badgeClass: 'bg-red-100 text-red-700'
        };
    }
    if (order.status === 'cancelled') {
        return {
            label: 'Order cancelled',
            badgeClass: 'bg-neutral-100 text-neutral-600'
        };
    }
    if (order.status === 'completed' || order.deliveryStatus === 'delivered') {
        return {
            label: 'Order delivered successfully',
            badgeClass: 'bg-green-100 text-green-700'
        };
    }
    if (order.status === 'accepted') {
        if (order.deliveryStatus === 'out_for_delivery') {
            return {
                label: 'Your order is on the way',
                badgeClass: 'bg-orange-100 text-orange-700'
            };
        }
        if (order.deliveryStatus === 'assigned' || order.deliveryManId) {
            return {
                label: 'Delivery partner assigned',
                badgeClass: 'bg-blue-100 text-blue-700'
            };
        }
        return {
            label: 'Order accepted, waiting for delivery partner assignment',
            badgeClass: 'bg-sky-100 text-sky-700'
        };
    }
    return {
        label: order.status,
        badgeClass: 'bg-neutral-100 text-neutral-700'
    };
}

const MyOrdersPage = () => {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    useEffect(() => {
        fetchOrders();
    }, []);

    const fetchOrders = async () => {
        try {
            const response = await apiFetch('/api/orders');

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.message || 'Failed to fetch orders');
            }

            const data = await response.json();
            setOrders(data);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const formatDate = (dateString) => {
        const date = new Date(dateString);
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    const formatTime = (dateString) => {
        const date = new Date(dateString);
        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    return (
        <div className="min-h-screen bg-neutral-50">
            <DashboardNavbar address="Dashboard" permissionStatus="granted" />

            <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                <div className="flex items-center gap-4 mb-8">
                    <Link to="/dashboard" className="p-2 bg-white rounded-full border border-neutral-200 hover:bg-neutral-50 transition-colors">
                        <ArrowLeft size={20} className="text-neutral-600" />
                    </Link>
                    <h1 className="text-3xl font-bold text-neutral-900">My Orders</h1>
                </div>

                {loading ? (
                    <div className="text-center py-12">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
                        <p className="mt-4 text-neutral-500">Loading your orders...</p>
                    </div>
                ) : error ? (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center text-red-600">
                        {error}
                    </div>
                ) : orders.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-12 text-center">
                        <div className="w-16 h-16 bg-neutral-100 rounded-full flex items-center justify-center mx-auto mb-4 text-neutral-400">
                            <Package size={32} />
                        </div>
                        <h3 className="text-xl font-bold text-neutral-900 mb-2">No orders yet</h3>
                        <p className="text-neutral-500 mb-6">You haven't placed any fuel orders yet.</p>
                        <Link to="/dashboard" className="inline-flex items-center justify-center px-6 py-3 border border-transparent text-base font-medium rounded-md text-white bg-primary hover:bg-primary/90 transition-colors">
                            Order Fuel Now
                        </Link>
                    </div>
                ) : (
                    <div className="space-y-6">
                        {orders.map((order) => {
                            const statusInfo = getCustomerOrderStatusInfo(order);
                            return (
                                <div key={order._id} className="bg-white rounded-2xl border border-neutral-200 overflow-hidden hover:shadow-md transition-shadow">
                                    <div className="p-6">
                                        <div className="flex flex-col md:flex-row justify-between md:items-center gap-4 mb-6 border-b border-neutral-100 pb-6">
                                            <div>
                                                <div className="flex items-center gap-2 text-sm text-neutral-500 mb-1">
                                                    <span className="font-semibold text-neutral-900">Order #{order._id.slice(-6).toUpperCase()}</span>
                                                    <span>•</span>
                                                    <span>{formatDate(order.createdAt)} at {formatTime(order.createdAt)}</span>
                                                </div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold ${statusInfo.badgeClass}`}>
                                                        {statusInfo.label}
                                                    </span>
                                                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-neutral-100 text-neutral-600 capitalize">
                                                        {order.paymentMethod || 'cash'} • {order.paymentStatus}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-sm text-neutral-500">Total Cost</p>
                                                <p className="text-2xl font-bold text-neutral-900">₹{order.totalPrice.toFixed(2)}</p>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <div className="flex items-start gap-4">
                                                <div className="p-3 bg-neutral-50 rounded-xl">
                                                    <MapPin size={20} className="text-primary" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium text-neutral-500">Station</p>
                                                    <p className="font-semibold text-neutral-900">{order.stationId?.stationName || 'Unknown Station'}</p>
                                                    <p className="text-sm text-neutral-500">{order.stationId?.address || 'Address not available'}</p>
                                                    {order.deliveryAddress && (
                                                        <p className="text-xs text-neutral-500 mt-1">
                                                            <span className="font-medium text-neutral-700">Deliver to:</span> {order.deliveryAddress}
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-start gap-4">
                                                <div className="p-3 bg-neutral-50 rounded-xl">
                                                    <Fuel size={20} className="text-primary" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium text-neutral-500">Fuel Details</p>
                                                    <p className="font-semibold text-neutral-900 capitalize">{order.fuelType}</p>
                                                    <p className="text-sm text-neutral-500">{order.quantity} {order.fuelType === 'ev' ? 'kw' : 'Litres'}</p>
                                                </div>
                                            </div>

                                            {order.deliveryManId && (
                                                <div className="col-span-1 md:col-span-2 flex items-start gap-4 p-4 bg-orange-50 rounded-2xl border border-orange-100">
                                                    <div className="p-2 bg-white rounded-lg text-orange-600 shadow-sm">
                                                        <User size={20} />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-bold text-orange-600 uppercase tracking-wider mb-1">Your Delivery Partner</p>
                                                        <p className="font-bold text-neutral-900">{order.deliveryManId.name}</p>
                                                        <div className="flex items-center gap-2 text-sm text-neutral-600 mt-1">
                                                            <Clock size={14} className="text-neutral-400" />
                                                            Status: <span className="font-semibold capitalize text-orange-700">{order.deliveryStatus.replace(/_/g, ' ')}</span>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-sm text-neutral-600 mt-0.5">
                                                            <Phone size={14} className="text-neutral-400" />
                                                            {order.deliveryManId.phone}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </main>
        </div>
    );
};

export default MyOrdersPage;
